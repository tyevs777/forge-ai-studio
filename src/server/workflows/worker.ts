import "dotenv/config";
import { execFile } from "node:child_process";
import { hostname } from "node:os";
import { promisify } from "node:util";
import { Pool } from "pg";
import {
  claimWorkflowJob,
  completeWorkflowJob,
  failWorkflowJob,
  heartbeatWorkflowJob,
  recoverAbandonedWorkflowJobs,
  type WorkflowJob,
} from "./workflow-store";
import { processSandboxOperation } from "../sandboxes/sandbox-worker";

const execFileAsync = promisify(execFile);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  application_name: "forge-ai-studio-workflow-worker",
});

type WorkflowHandler = (job: WorkflowJob, signal: AbortSignal) => Promise<void>;
const handlers = new Map<string, WorkflowHandler>();
let stopping = false;

function positiveIntegerEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function registerHandler(kind: string, handler: WorkflowHandler): void {
  if (!/^[a-z][a-z0-9_.-]{0,99}$/.test(kind) || handlers.has(kind)) {
    throw new Error("Workflow handler registration is invalid or duplicated.");
  }
  handlers.set(kind, handler);
}

async function runCommand(command: string, args: string[], timeout: number): Promise<void> {
  try {
    await execFileAsync(command, args, {
      cwd: process.cwd(),
      env: process.env,
      timeout,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "unknown")
      : "unknown";
    throw new Error(`Allowlisted command failed (${command}, ${code}).`);
  }
}

function registerBuiltInHandlers(): void {
  registerHandler("repository.health", async (_job, signal) => {
    if (signal.aborted) throw new Error("Job lease was lost.");
    await runCommand("git", ["rev-parse", "--is-inside-work-tree"], 10_000);
    await runCommand("git", ["status", "--short"], 10_000);
    await runCommand("git", ["rev-parse", "--abbrev-ref", "HEAD"], 10_000);
    await runCommand("git", ["rev-parse", "--short", "HEAD"], 10_000);
    if (signal.aborted) throw new Error("Job lease was lost.");
  });

  registerHandler("repository.verify", async (job, signal) => {
    const rawChecks = job.payload.checks ?? ["lint", "typecheck", "test", "build"];
    if (!Array.isArray(rawChecks) || rawChecks.length < 1 || rawChecks.length > 4 ||
        rawChecks.some((check) => typeof check !== "string" ||
          !["lint", "typecheck", "test", "build"].includes(check)) ||
        new Set(rawChecks).size !== rawChecks.length) {
      throw new Error("Verification job checks are invalid.");
    }
    for (const check of rawChecks as string[]) {
      if (signal.aborted) throw new Error("Job lease was lost.");
      await runCommand("npm", ["run", check], 15 * 60_000);
    }
  });
}

function registerSandboxHandler(): void {
  registerHandler("sandbox.operation", (job, signal) => processSandboxOperation(pool, job, signal));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeJob(job: WorkflowJob, workerId: string, leaseSeconds: number): Promise<void> {
  const handler = handlers.get(job.kind);
  if (!handler) return;

  const controller = new AbortController();
  let heartbeatBusy = false;
  const heartbeat = setInterval(() => {
    if (heartbeatBusy || controller.signal.aborted) return;
    heartbeatBusy = true;
    void heartbeatWorkflowJob(pool, job.id, workerId, leaseSeconds)
      .then((owned) => {
        if (!owned) {
          console.error(`Workflow lease lost for job ${job.id}.`);
          controller.abort();
        }
      })
      .catch(() => {
        console.error(`Workflow heartbeat failed for job ${job.id}.`);
        controller.abort();
      })
      .finally(() => {
        heartbeatBusy = false;
      });
  }, Math.max(2_000, Math.floor((leaseSeconds * 1000) / 3)));

  try {
    await handler(job, controller.signal);
    if (controller.signal.aborted) throw new Error("Worker lost its job lease.");
    const completed = await completeWorkflowJob(pool, job.id, workerId);
    if (!completed) console.error(`Could not complete job ${job.id}: worker no longer owns its lease.`);
    else console.info(`Completed workflow job ${job.id} (${job.kind}).`);
  } catch (error) {
    const safeMessage = error instanceof Error ? error.message : "Unknown handler failure.";
    console.error(`Workflow job ${job.id} failed: ${safeMessage.slice(0, 300)}`);
    await failWorkflowJob(pool, job.id, workerId, "Workflow handler failed; inspect worker logs.");
  } finally {
    clearInterval(heartbeat);
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required by the workflow worker.");
  const pollMs = positiveIntegerEnv("WORKFLOW_POLL_INTERVAL_MS", 2_000, 250, 60_000);
  const leaseSeconds = positiveIntegerEnv("WORKFLOW_LEASE_SECONDS", 120, 10, 3_600);
  const workerId = process.env.WORKFLOW_WORKER_ID ?? `${hostname()}:${process.pid}`;
  if (workerId.length > 200) throw new Error("WORKFLOW_WORKER_ID must be at most 200 characters.");

  if (process.env.FORGE_WORKER_MODE === "sandbox") registerSandboxHandler();
  else registerBuiltInHandlers();
  process.on("SIGINT", () => { stopping = true; });
  process.on("SIGTERM", () => { stopping = true; });

  console.info(`Forge workflow worker ${workerId} started; registered kinds: ${[...handlers.keys()].join(", ")}.`);
  let lastRecoveryAt = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastRecoveryAt > 30_000) {
        const recovered = await recoverAbandonedWorkflowJobs(pool);
        if (recovered > 0) console.info(`Recovered ${recovered} abandoned workflow job(s).`);
        lastRecoveryAt = Date.now();
      }
      const job = await claimWorkflowJob(pool, workerId, leaseSeconds, [...handlers.keys()]);
      if (job) {
        await executeJob(job, workerId, leaseSeconds);
      } else {
        await delay(pollMs);
      }
    } catch (error) {
      console.error("Workflow worker poll failed.", error instanceof Error ? error.message : "Unknown error.");
      await delay(Math.min(pollMs * 2, 30_000));
    }
  }
  console.info("Workflow worker is stopping after the current job.");
}

void main()
  .catch((error: unknown) => {
    console.error("Workflow worker stopped unexpectedly.", error instanceof Error ? error.message : "Unknown error.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
