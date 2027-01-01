import type { ResourceLimits } from "./sandbox-schema";

export type CreateSandboxInput = {
  sandboxId: string;
  imageRef: string;
  limits: ResourceLimits;
};

export type ExecutionOptions = {
  timeoutSeconds: number;
  outputBytes: number;
  signal?: AbortSignal;
};

export type ExecutionResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
};

export type SandboxStatus = {
  state: "running" | "stopped" | "missing";
  startedAt?: string;
};

export type SandboxMetrics = {
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
};

export interface SandboxProvider {
  create(input: CreateSandboxInput, signal?: AbortSignal): Promise<void>;
  start(sandboxId: string, signal?: AbortSignal): Promise<void>;
  stop(sandboxId: string, signal?: AbortSignal): Promise<void>;
  restart(sandboxId: string, signal?: AbortSignal): Promise<void>;
  destroy(sandboxId: string, signal?: AbortSignal): Promise<void>;
  execute(sandboxId: string, command: string, options: ExecutionOptions): Promise<ExecutionResult>;
  getStatus(sandboxId: string, signal?: AbortSignal): Promise<SandboxStatus>;
  getMetrics(sandboxId: string, signal?: AbortSignal): Promise<SandboxMetrics>;
  getPreviewUrl(sandboxId: string, port: number): Promise<string>;
}

export class SandboxProviderError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SandboxProviderError";
  }
}
