import type { Pool, PoolClient } from "pg";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type WorkflowJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface WorkflowJob {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  status: WorkflowJobStatus;
  priority: number;
  run_at: Date;
  attempts: number;
  max_attempts: number;
  idempotency_key: string | null;
  locked_at: Date | null;
  heartbeat_at: Date | null;
  lease_expires_at: Date | null;
  locked_by: string | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
}

export interface EnqueueWorkflowJobInput {
  kind: string;
  payload?: Record<string, unknown>;
  priority?: number;
  runAt?: Date;
  maxAttempts?: number;
  idempotencyKey?: string;
}

function validateJobInput(input: EnqueueWorkflowJobInput): string {
  if (!/^[a-z][a-z0-9_.-]{0,99}$/.test(input.kind)) {
    throw new Error("Workflow job kind is invalid.");
  }
  const payload = input.payload ?? {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Workflow job payload must be an object.");
  }
  let payloadJson: string;
  try {
    payloadJson = JSON.stringify(payload);
  } catch {
    throw new Error("Workflow job payload must be JSON serializable.");
  }
  if (payloadJson === undefined || Buffer.byteLength(payloadJson, "utf8") > 65_536) {
    throw new Error("Workflow job payload exceeds the 64 KiB limit.");
  }
  const priority = input.priority ?? 0;
  if (!Number.isInteger(priority) || priority < -100 || priority > 100) {
    throw new Error("Workflow job priority must be an integer between -100 and 100.");
  }
  const maxAttempts = input.maxAttempts ?? 5;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw new Error("Workflow job maxAttempts must be between 1 and 20.");
  }
  if (input.runAt && !Number.isFinite(input.runAt.getTime())) {
    throw new Error("Workflow job runAt must be a valid date.");
  }
  if (input.idempotencyKey !== undefined &&
      (input.idempotencyKey.length < 1 || input.idempotencyKey.length > 200)) {
    throw new Error("Workflow job idempotencyKey must be between 1 and 200 characters.");
  }
  return payloadJson;
}

/** Insert once; reusing an idempotency key with different work is an error. */
export async function enqueueWorkflowJob(
  db: Queryable,
  input: EnqueueWorkflowJobInput,
): Promise<WorkflowJob> {
  const payloadJson = validateJobInput(input);
  const inserted = await db.query<WorkflowJob>(
    `INSERT INTO workflow_jobs(kind, payload, priority, run_at, max_attempts, idempotency_key)
     VALUES ($1, $2::jsonb, $3, COALESCE($4::timestamptz, now()), $5, $6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [input.kind, payloadJson, input.priority ?? 0, input.runAt ?? null, input.maxAttempts ?? 5, input.idempotencyKey ?? null],
  );
  if (inserted.rows[0]) return inserted.rows[0];
  if (!input.idempotencyKey) throw new Error("Workflow job insert did not return a row.");
  const existing = await db.query<WorkflowJob>(
    `SELECT * FROM workflow_jobs
     WHERE idempotency_key = $1 AND kind = $2 AND payload = $3::jsonb`,
    [input.idempotencyKey, input.kind, payloadJson],
  );
  if (!existing.rows[0]) {
    throw new Error("Workflow job idempotency key was already used for different work.");
  }
  return existing.rows[0];
}

/** Atomically lease one ready job; SKIP LOCKED allows multiple workers to poll safely. */
export async function claimWorkflowJob(
  db: Queryable,
  workerId: string,
  leaseSeconds = 60,
  allowedKinds?: string[],
): Promise<WorkflowJob | null> {
  if (!workerId || workerId.length > 200) throw new Error("Workflow worker ID is invalid.");
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > 3600) {
    throw new Error("Workflow lease must be between 5 and 3600 seconds.");
  }
  if (allowedKinds?.some((kind) => !/^[a-z][a-z0-9_.-]{0,99}$/.test(kind))) {
    throw new Error("Workflow allowed job kinds are invalid.");
  }
  if (allowedKinds?.length === 0) return null;
  const result = await db.query<WorkflowJob>(
    `WITH candidate AS (
       SELECT id FROM workflow_jobs
       WHERE status = 'queued' AND run_at <= now() AND attempts < max_attempts
         AND ($3::text[] IS NULL OR kind = ANY($3::text[]))
       ORDER BY priority DESC, run_at ASC, created_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     UPDATE workflow_jobs AS job
     SET status = 'running', attempts = job.attempts + 1,
         locked_at = now(), heartbeat_at = now(),
         lease_expires_at = now() + make_interval(secs => $2::integer),
         locked_by = $1, updated_at = now(), completed_at = NULL
     FROM candidate
     WHERE job.id = candidate.id
     RETURNING job.*`,
    [workerId, leaseSeconds, allowedKinds ?? null],
  );
  return result.rows[0] ?? null;
}

/** Extend a live lease. A false result means the worker no longer owns the job. */
export async function heartbeatWorkflowJob(
  db: Queryable,
  jobId: string,
  workerId: string,
  leaseSeconds = 60,
): Promise<boolean> {
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > 3600) {
    throw new Error("Workflow lease must be between 5 and 3600 seconds.");
  }
  const result = await db.query(
    `UPDATE workflow_jobs
     SET heartbeat_at = now(), lease_expires_at = now() + make_interval(secs => $3::integer),
         updated_at = now()
     WHERE id = $1 AND status = 'running' AND locked_by = $2`,
    [jobId, workerId, leaseSeconds],
  );
  return (result.rowCount ?? 0) === 1;
}

export async function completeWorkflowJob(
  db: Queryable,
  jobId: string,
  workerId: string,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE workflow_jobs
     SET status = 'succeeded', locked_at = NULL, heartbeat_at = NULL,
         lease_expires_at = NULL, locked_by = NULL, last_error = NULL,
         completed_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'running' AND locked_by = $2`,
    [jobId, workerId],
  );
  return (result.rowCount ?? 0) === 1;
}

/** Retry with bounded exponential backoff; store only sanitized error text. */
export async function failWorkflowJob(
  db: Queryable,
  jobId: string,
  workerId: string,
  sanitizedError: string,
  retryBaseSeconds = 15,
): Promise<boolean> {
  if (!Number.isInteger(retryBaseSeconds) || retryBaseSeconds < 1 || retryBaseSeconds > 3600) {
    throw new Error("Workflow retry base must be between 1 and 3600 seconds.");
  }
  const errorText = sanitizedError.slice(0, 2000);
  const result = await db.query(
    `UPDATE workflow_jobs
     SET status = CASE WHEN attempts < max_attempts THEN 'queued' ELSE 'failed' END,
         run_at = CASE WHEN attempts < max_attempts
           THEN now() + make_interval(secs => LEAST($3::integer * (2 ^ LEAST(attempts - 1, 10))::integer, 86400))
           ELSE run_at END,
         locked_at = NULL, heartbeat_at = NULL, lease_expires_at = NULL, locked_by = NULL,
         last_error = $4,
         completed_at = CASE WHEN attempts < max_attempts THEN NULL ELSE now() END,
         updated_at = now()
     WHERE id = $1 AND status = 'running' AND locked_by = $2`,
    [jobId, workerId, retryBaseSeconds, errorText],
  );
  return (result.rowCount ?? 0) === 1;
}

/** Requeue expired leases, or terminally fail jobs that exhausted their attempts. */
export async function recoverAbandonedWorkflowJobs(db: Queryable): Promise<number> {
  const result = await db.query(
    `UPDATE workflow_jobs
     SET status = CASE WHEN attempts < max_attempts THEN 'queued' ELSE 'failed' END,
         run_at = now(),
         locked_at = NULL, heartbeat_at = NULL, lease_expires_at = NULL, locked_by = NULL,
         last_error = CASE WHEN attempts < max_attempts
           THEN 'Worker lease expired; job returned to queue'
           ELSE 'Worker lease expired after maximum attempts' END,
         completed_at = CASE WHEN attempts < max_attempts THEN NULL ELSE now() END,
         updated_at = now()
     WHERE status = 'running' AND lease_expires_at < now()`,
  );
  return result.rowCount ?? 0;
}
