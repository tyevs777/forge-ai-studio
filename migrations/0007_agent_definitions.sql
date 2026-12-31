-- Tenant-scoped agent definitions (Phase 5 / AG-001). System prompts and
-- tool allowlists are tenant data; execution is NOT implemented yet.
CREATE TABLE agent_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  system_prompt text NOT NULL CHECK (length(system_prompt) BETWEEN 1 AND 16000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  tool_allowlist text[] NOT NULL DEFAULT '{}'::text[] CHECK (array_length(tool_allowlist, 1) IS NULL OR array_length(tool_allowlist, 1) <= 16),
  model text CHECK (model IS NULL OR length(model) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name),
  UNIQUE (id, organization_id)
);
CREATE INDEX agent_definitions_org_updated_idx ON agent_definitions(organization_id, updated_at DESC, id DESC);
ALTER TABLE agent_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_definitions FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_definitions_tenant_isolation ON agent_definitions
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());
