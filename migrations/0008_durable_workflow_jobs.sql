-- Durable, database-backed workflow queue. Jobs are internal control-plane records;
-- tenant authorization must still be rechecked by each handler before touching tenant data.
CREATE TABLE workflow_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_.-]{0,99}$'),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100),
  run_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  idempotency_key text UNIQUE CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 200),
  locked_at timestamptz,
  heartbeat_at timestamptz,
  lease_expires_at timestamptz,
  locked_by text,
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (status = 'running' AND locked_at IS NOT NULL AND heartbeat_at IS NOT NULL
      AND lease_expires_at IS NOT NULL AND locked_by IS NOT NULL)
    OR (status <> 'running' AND locked_at IS NULL AND heartbeat_at IS NULL
      AND lease_expires_at IS NULL AND locked_by IS NULL)
  ),
  CHECK ((status IN ('succeeded', 'failed')) = (completed_at IS NOT NULL))
);

CREATE INDEX workflow_jobs_ready_idx
  ON workflow_jobs(priority DESC, run_at ASC, created_at ASC)
  WHERE status = 'queued';
CREATE INDEX workflow_jobs_lease_idx
  ON workflow_jobs(lease_expires_at)
  WHERE status = 'running';
CREATE INDEX workflow_jobs_kind_created_idx
  ON workflow_jobs(kind, created_at DESC);
