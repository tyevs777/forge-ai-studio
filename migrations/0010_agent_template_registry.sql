CREATE TABLE agent_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug),
  UNIQUE (organization_id, created_by, idempotency_key),
  UNIQUE (id, organization_id)
);

CREATE TABLE agent_template_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  template_id uuid NOT NULL,
  version text NOT NULL CHECK (
    version ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'
  ),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'validating', 'building', 'published', 'deprecated', 'disabled', 'failed')),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  image_repository text NOT NULL CHECK (
    length(image_repository) BETWEEN 1 AND 255
    AND image_repository !~ ':[^/]+$'
  ),
  image_digest text NOT NULL CHECK (image_digest ~ '^sha256:[a-f0-9]{64}$'),
  runtime_compatibility text[] NOT NULL CHECK (
    cardinality(runtime_compatibility) BETWEEN 1 AND 3
    AND runtime_compatibility <@ ARRAY['docker', 'kata', 'gvisor']::text[]
  ),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (template_id, organization_id)
    REFERENCES agent_templates(id, organization_id) ON DELETE CASCADE,
  UNIQUE (template_id, version),
  UNIQUE (organization_id, created_by, idempotency_key),
  UNIQUE (id, organization_id),
  CHECK (status <> 'published' OR published_at IS NOT NULL),
  CHECK (definition @> jsonb_build_object(
    'apiVersion', 'forge.ai/v1',
    'kind', 'AgentTemplate',
    'metadata', jsonb_build_object('version', version),
    'image', jsonb_build_object('repository', image_repository, 'digest', image_digest),
    'runtime', jsonb_build_object('compatibleWith', to_jsonb(runtime_compatibility))
  )),
  CHECK (definition #>> '{metadata,visibility}' = 'organization')
);

CREATE INDEX agent_templates_org_created_idx
  ON agent_templates(organization_id, created_at DESC, id);
CREATE INDEX agent_template_versions_org_template_created_idx
  ON agent_template_versions(organization_id, template_id, created_at DESC);
CREATE INDEX agent_template_versions_published_idx
  ON agent_template_versions(organization_id, template_id, version)
  WHERE status = 'published';

CREATE FUNCTION prevent_agent_template_version_definition_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'draft' AND NEW.status IN ('validating', 'disabled'))
    OR (OLD.status = 'validating' AND NEW.status IN ('draft', 'building', 'failed', 'disabled'))
    OR (OLD.status = 'building' AND NEW.status IN ('published', 'failed', 'disabled'))
    OR (OLD.status = 'published' AND NEW.status IN ('deprecated', 'disabled'))
    OR (OLD.status = 'deprecated' AND NEW.status = 'disabled')
    OR (OLD.status = 'failed' AND NEW.status IN ('draft', 'validating', 'disabled'))
  ) THEN
    RAISE EXCEPTION 'Invalid agent template version lifecycle transition.';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.template_id IS DISTINCT FROM OLD.template_id
    OR NEW.version IS DISTINCT FROM OLD.version
    OR NEW.definition IS DISTINCT FROM OLD.definition
    OR NEW.image_repository IS DISTINCT FROM OLD.image_repository
    OR NEW.image_digest IS DISTINCT FROM OLD.image_digest
    OR NEW.runtime_compatibility IS DISTINCT FROM OLD.runtime_compatibility
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
    OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
    OR (OLD.status = 'published' AND NEW.published_at IS DISTINCT FROM OLD.published_at)
  THEN
    RAISE EXCEPTION 'Agent template version definition is immutable.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER agent_template_versions_immutable_definition
  BEFORE UPDATE ON agent_template_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_agent_template_version_definition_update();

ALTER TABLE agent_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_templates FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_templates_tenant_isolation ON agent_templates
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());

ALTER TABLE agent_template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_template_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_template_versions_tenant_isolation ON agent_template_versions
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());
