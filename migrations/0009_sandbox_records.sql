CREATE TABLE sandboxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  profile text NOT NULL CHECK (profile IN ('standard', 'isolated', 'high-security', 'wasm')),
  provider text NOT NULL CHECK (provider IN ('docker', 'kata', 'gvisor', 'wasmtime', 'firecracker')),
  image_ref text NOT NULL CHECK (length(image_ref) BETWEEN 1 AND 512),
  resource_limits jsonb NOT NULL CHECK (jsonb_typeof(resource_limits) = 'object'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'creating', 'running', 'stopping', 'stopped', 'failed', 'expired', 'destroying', 'destroyed')),
  provider_sandbox_id text,
  failure_reason text CHECK (failure_reason IS NULL OR length(failure_reason) <= 500),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, organization_id) REFERENCES projects(id, organization_id) ON DELETE CASCADE,
  UNIQUE (id, organization_id)
);

CREATE INDEX sandboxes_org_project_created_idx
  ON sandboxes(organization_id, project_id, created_at DESC);
CREATE INDEX sandboxes_expiration_idx
  ON sandboxes(expires_at)
  WHERE status IN ('pending', 'creating', 'running', 'stopped');

ALTER TABLE sandboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sandboxes FORCE ROW LEVEL SECURITY;
CREATE POLICY sandboxes_tenant_isolation ON sandboxes
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());

CREATE TABLE sandbox_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sandbox_id uuid NOT NULL,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('create', 'start', 'stop', 'restart', 'destroy', 'execute')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  input jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(input) = 'object'),
  result jsonb,
  error_code text CHECK (error_code IS NULL OR length(error_code) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  FOREIGN KEY (sandbox_id, organization_id) REFERENCES sandboxes(id, organization_id) ON DELETE CASCADE,
  UNIQUE (organization_id, requested_by, idempotency_key),
  UNIQUE (id, organization_id)
);

CREATE INDEX sandbox_operations_sandbox_created_idx
  ON sandbox_operations(organization_id, sandbox_id, created_at DESC);
CREATE INDEX sandbox_operations_pending_idx
  ON sandbox_operations(status, created_at)
  WHERE status IN ('queued', 'running');

ALTER TABLE sandbox_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sandbox_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY sandbox_operations_tenant_isolation ON sandbox_operations
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());
