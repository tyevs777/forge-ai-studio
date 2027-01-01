import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CreateSandboxInput, ExecutionOptions, ExecutionResult, SandboxMetrics, SandboxProvider, SandboxStatus } from "./sandbox-provider";
import { SandboxProviderError } from "./sandbox-provider";

const execFileAsync = promisify(execFile);
const CONTAINER_PREFIX = "forge-sandbox-";
const WORKSPACE_VOLUME_PREFIX = "forge-workspace-";

type DockerCommand = (args: string[], options: { signal?: AbortSignal; timeoutMs?: number; maxBuffer?: number }) =>
  Promise<{ stdout: string; stderr: string }>;
type DockerInspection = {
  State?: { Running?: boolean; StartedAt?: string };
  Config?: { Labels?: Record<string, string> };
};

class DockerContainerNotFoundError extends Error {}

class DockerCommandError extends SandboxProviderError {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;

  constructor(input: { exitCode: number; stdout: string; stderr: string; timedOut: boolean }) {
    super("Docker operation failed.");
    this.exitCode = input.exitCode;
    this.stdout = input.stdout;
    this.stderr = input.stderr;
    this.timedOut = input.timedOut;
  }
}

function containerName(sandboxId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sandboxId)) {
    throw new SandboxProviderError("Sandbox ID is invalid.");
  }
  return `${CONTAINER_PREFIX}${sandboxId}`;
}

function byteCount(value: string): number {
  const match = /^\s*([\d.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)\s*$/i.exec(value);
  if (!match) throw new SandboxProviderError("Docker returned an unrecognized memory metric.");
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit === "b" ? 1
    : unit === "kib" ? 1024
      : unit === "mib" ? 1024 ** 2
        : unit === "gib" ? 1024 ** 3
          : unit === "kb" ? 1000
            : unit === "mb" ? 1000 ** 2
              : 1000 ** 3;
  return Math.round(amount * multiplier);
}

export class DockerSandboxProvider implements SandboxProvider {
  private readonly command: DockerCommand;
  constructor(options: { command?: DockerCommand } = {}) {
    this.command = options.command ?? (async (args, commandOptions) => {
      try {
        const result = await execFileAsync("docker", args, {
          windowsHide: true,
          timeout: commandOptions.timeoutMs ?? 30_000,
          maxBuffer: commandOptions.maxBuffer ?? 256 * 1024,
          signal: commandOptions.signal,
        });
        return { stdout: result.stdout, stderr: result.stderr };
      } catch (error) {
        const failure = typeof error === "object" && error !== null ? error as {
          code?: unknown;
          stdout?: unknown;
          stderr?: unknown;
          killed?: unknown;
          signal?: unknown;
        } : {};
        const code = typeof failure.code === "number" ? failure.code : -1;
        const stderr = typeof failure.stderr === "string" ? failure.stderr : "";
        if (code === 1 && /no such (?:object|container)/i.test(stderr)) {
          throw new DockerContainerNotFoundError();
        }
        throw new DockerCommandError({
          exitCode: code,
          stdout: typeof failure.stdout === "string" ? failure.stdout : "",
          stderr,
          timedOut: failure.killed === true || failure.signal === "SIGTERM",
        });
      }
    });
  }

  async create(input: CreateSandboxInput, signal?: AbortSignal): Promise<void> {
    const name = containerName(input.sandboxId);
    const volume = `${WORKSPACE_VOLUME_PREFIX}${input.sandboxId}`;
    const args = [
      "create",
      "--name", name,
      "--label", `forge.sandbox.id=${input.sandboxId}`,
      "--network", "none",
      "--cpus", String(input.limits.cpuCores),
      "--memory", `${input.limits.memoryMiB}m`,
      "--memory-swap", `${input.limits.memoryMiB}m`,
      "--pids-limit", String(input.limits.maxProcesses),
      "--read-only",
      "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "--user", "1000:1000",
      "--workdir", "/workspace",
      "--mount", `type=volume,source=${volume},target=/workspace`,
      "--entrypoint", "/bin/sleep",
      input.imageRef,
      "infinity",
    ];
    try {
      await this.command(args, { signal, timeoutMs: 60_000 });
    } catch (error) {
      const current = await this.inspect(name, signal);
      if (!current || current.Config?.Labels?.["forge.sandbox.id"] !== input.sandboxId) throw error;
    }
  }

  async start(sandboxId: string, signal?: AbortSignal): Promise<void> {
    await this.command(["start", containerName(sandboxId)], { signal });
  }

  async stop(sandboxId: string, signal?: AbortSignal): Promise<void> {
    const name = containerName(sandboxId);
    if (!(await this.inspect(name, signal))) return;
    await this.command(["stop", "--time", "5", name], { signal, timeoutMs: 15_000 });
  }

  async restart(sandboxId: string, signal?: AbortSignal): Promise<void> {
    await this.command(["restart", "--time", "5", containerName(sandboxId)], { signal, timeoutMs: 20_000 });
  }

  async destroy(sandboxId: string, signal?: AbortSignal): Promise<void> {
    const name = containerName(sandboxId);
    if (!(await this.inspect(name, signal))) return;
    await this.command(["rm", "--force", name], { signal, timeoutMs: 20_000 });
  }

  async execute(sandboxId: string, command: string, options: ExecutionOptions): Promise<ExecutionResult> {
    const timeoutSeconds = Math.max(1, Math.min(300, options.timeoutSeconds));
    const outputBytes = Math.max(1_024, Math.min(65_536, options.outputBytes));
    try {
      const result = await this.command(
        [
          "exec",
          containerName(sandboxId),
          "/usr/bin/timeout",
          "--signal=KILL",
          `${timeoutSeconds}s`,
          "/bin/sh",
          "-lc",
          command,
        ],
        { signal: options.signal, timeoutMs: (timeoutSeconds + 10) * 1_000, maxBuffer: outputBytes + 1 },
      );
      return {
        exitCode: 0,
        ...limitOutput(result.stdout, result.stderr, outputBytes),
      };
    } catch (error) {
      if (!(error instanceof DockerCommandError)) throw error;
      const output = limitOutput(error.stdout, error.stderr, outputBytes);
      return {
        exitCode: error.timedOut ? 124 : error.exitCode,
        ...output,
        truncated: output.truncated || error.timedOut,
      };
    }
  }

  async getStatus(sandboxId: string, signal?: AbortSignal): Promise<SandboxStatus> {
    const data = await this.inspect(containerName(sandboxId), signal);
    if (!data) return { state: "missing" };
    const running = data.State?.Running === true;
    return {
      state: running ? "running" : "stopped",
      ...(typeof data.State?.StartedAt === "string" ? { startedAt: data.State.StartedAt } : {}),
    };
  }

  async getMetrics(sandboxId: string, signal?: AbortSignal): Promise<SandboxMetrics> {
    const result = await this.command(
      ["stats", "--no-stream", "--format", "{{json .}}", containerName(sandboxId)],
      { signal, timeoutMs: 15_000 },
    );
    let metric: { CPUPerc?: string; MemUsage?: string };
    try {
      metric = JSON.parse(result.stdout.trim()) as typeof metric;
    } catch {
      throw new SandboxProviderError("Docker returned invalid metrics.");
    }
    if (!metric.CPUPerc || !metric.MemUsage) throw new SandboxProviderError("Docker metrics are incomplete.");
    const [used, limit] = metric.MemUsage.split("/").map((part) => part.trim());
    if (!used || !limit) throw new SandboxProviderError("Docker returned invalid memory metrics.");
    const cpuPercent = Number(metric.CPUPerc.replace("%", ""));
    if (!Number.isFinite(cpuPercent)) throw new SandboxProviderError("Docker returned invalid CPU metrics.");
    return { cpuPercent, memoryBytes: byteCount(used), memoryLimitBytes: byteCount(limit) };
  }

  async getPreviewUrl(_sandboxId: string, port: number): Promise<string> {
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new SandboxProviderError("Preview port is invalid.");
    throw new SandboxProviderError("Authenticated preview gateway is not configured.");
  }

  private async inspect(name: string, signal?: AbortSignal): Promise<DockerInspection | null> {
    try {
      const result = await this.command(["inspect", name], { signal, timeoutMs: 10_000 });
      const parsed: unknown = JSON.parse(result.stdout);
      if (!Array.isArray(parsed) || !parsed[0] || typeof parsed[0] !== "object") {
        throw new SandboxProviderError("Docker returned an invalid container inspection.");
      }
      return parsed[0] as DockerInspection;
    } catch (error) {
      if (error instanceof DockerContainerNotFoundError) return null;
      throw error;
    }
  }
}

function limitOutput(stdout: string, stderr: string, outputBytes: number): {
  stdout: string;
  stderr: string;
  truncated: boolean;
} {
  const stdoutBytes = Buffer.from(stdout);
  const stderrBytes = Buffer.from(stderr);
  const used = Math.min(stdoutBytes.byteLength, outputBytes);
  const remaining = Math.max(0, outputBytes - used);
  return {
    stdout: stdoutBytes.subarray(0, used).toString("utf8"),
    stderr: stderrBytes.subarray(0, remaining).toString("utf8"),
    truncated: stdoutBytes.byteLength > used || stderrBytes.byteLength > remaining,
  };
}
