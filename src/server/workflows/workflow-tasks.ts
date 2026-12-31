import type { Pool, PoolClient } from "pg";
import { enqueueWorkflowJob, type EnqueueWorkflowJobInput, type WorkflowJob } from "./workflow-store";

type WorkflowDatabase = Pick<Pool, "query"> | Pick<PoolClient, "query">;
type SchedulingOptions = Pick<EnqueueWorkflowJobInput, "priority" | "runAt" | "maxAttempts" | "idempotencyKey">;

export const REPOSITORY_VERIFICATION_CHECKS = ["lint", "typecheck", "test", "build"] as const;
export type RepositoryVerificationCheck = (typeof REPOSITORY_VERIFICATION_CHECKS)[number];

function validateChecks(checks: readonly RepositoryVerificationCheck[]): RepositoryVerificationCheck[] {
  if (!Array.isArray(checks) || checks.length < 1 || checks.length > REPOSITORY_VERIFICATION_CHECKS.length) {
    throw new Error("At least one and at most four repository verification checks are required.");
  }
  const unique = new Set<string>();
  for (const check of checks) {
    if (!REPOSITORY_VERIFICATION_CHECKS.includes(check)) {
      throw new Error("Repository verification contains an unsupported check.");
    }
    if (unique.has(check)) throw new Error("Repository verification checks must be unique.");
    unique.add(check);
  }
  return [...checks];
}

/** Queue a read-only repository metadata check for the worker's configured checkout. */
export async function enqueueRepositoryHealthCheck(
  db: WorkflowDatabase,
  options: SchedulingOptions = {},
): Promise<WorkflowJob> {
  return enqueueWorkflowJob(db, {
    kind: "repository.health",
    payload: {},
    ...options,
  });
}

/** Queue only the fixed npm scripts supported by the built-in worker. */
export async function enqueueRepositoryVerification(
  db: WorkflowDatabase,
  input: SchedulingOptions & { checks?: readonly RepositoryVerificationCheck[] } = {},
): Promise<WorkflowJob> {
  const { checks = REPOSITORY_VERIFICATION_CHECKS, ...options } = input;
  return enqueueWorkflowJob(db, {
    kind: "repository.verify",
    payload: { checks: validateChecks(checks) },
    ...options,
  });
}
