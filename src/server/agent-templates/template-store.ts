import type { PoolClient } from "pg";
import type { AgentTemplateDefinition } from "./template-schema";
import type { AgentTemplateStatus } from "./template-lifecycle";

export type AgentTemplateVersionRecord = {
  id: string;
  organizationId: string;
  templateId: string;
  version: string;
  status: AgentTemplateStatus;
  definition: AgentTemplateDefinition;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
};

export type AgentTemplateRecord = {
  id: string;
  organizationId: string;
  slug: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  versions: AgentTemplateVersionRecord[];
};

type TemplateRow = {
  id: string;
  organization_id: string;
  slug: string;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  version_id: string;
  version: string;
  status: AgentTemplateStatus;
  definition: AgentTemplateDefinition;
  version_created_by: string;
  version_created_at: Date;
  version_updated_at: Date;
  published_at: Date | null;
};

export class AgentTemplateNotFoundError extends Error {
  constructor() {
    super("Agent template not found.");
    this.name = "AgentTemplateNotFoundError";
  }
}

export class AgentTemplateConflictError extends Error {
  constructor(message = "Agent template version already exists.") {
    super(message);
    this.name = "AgentTemplateConflictError";
  }
}

export class AgentTemplateIdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was already used for a different agent template request.");
    this.name = "AgentTemplateIdempotencyConflictError";
  }
}

function mapRows(rows: TemplateRow[]): AgentTemplateRecord[] {
  const templates = new Map<string, AgentTemplateRecord>();
  for (const row of rows) {
    let template = templates.get(row.id);
    if (!template) {
      template = {
        id: row.id,
        organizationId: row.organization_id,
        slug: row.slug,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        versions: [],
      };
      templates.set(row.id, template);
    }
    template.versions.push({
      id: row.version_id,
      organizationId: row.organization_id,
      templateId: row.id,
      version: row.version,
      status: row.status,
      definition: row.definition,
      createdBy: row.version_created_by,
      createdAt: row.version_created_at,
      updatedAt: row.version_updated_at,
      publishedAt: row.published_at,
    });
  }
  return [...templates.values()];
}

const SELECT_COLUMNS = `
  t.id, t.organization_id, t.slug, t.created_by, t.created_at, t.updated_at,
  v.id AS version_id, v.version, v.status, v.definition,
  v.created_by AS version_created_by, v.created_at AS version_created_at,
  v.updated_at AS version_updated_at, v.published_at`;

export async function listAgentTemplates(
  client: PoolClient,
  input: { organizationId: string },
): Promise<AgentTemplateRecord[]> {
  const result = await client.query<TemplateRow>(
    `SELECT ${SELECT_COLUMNS}
     FROM agent_templates t
     LEFT JOIN agent_template_versions v ON v.template_id = t.id AND v.organization_id = t.organization_id
     WHERE t.organization_id = $1
     ORDER BY t.created_at DESC, t.id, v.created_at DESC`,
    [input.organizationId],
  );
  return mapRows(result.rows);
}

export async function getAgentTemplate(
  client: PoolClient,
  input: { organizationId: string; templateId: string },
): Promise<AgentTemplateRecord | null> {
  const result = await client.query<TemplateRow>(
    `SELECT ${SELECT_COLUMNS}
     FROM agent_templates t
     LEFT JOIN agent_template_versions v ON v.template_id = t.id AND v.organization_id = t.organization_id
     WHERE t.organization_id = $1 AND t.id = $2
     ORDER BY v.created_at DESC`,
    [input.organizationId, input.templateId],
  );
  return mapRows(result.rows)[0] ?? null;
}

export async function getAgentTemplateByIdempotency(
  client: PoolClient,
  input: { organizationId: string; actorUserId: string; idempotencyKey: string },
): Promise<{ template: AgentTemplateRecord; requestHash: string } | null> {
  const found = await client.query<{ id: string; request_hash: string }>(
    `SELECT id, request_hash FROM agent_templates
     WHERE organization_id = $1 AND created_by = $2 AND idempotency_key = $3`,
    [input.organizationId, input.actorUserId, input.idempotencyKey],
  );
  const row = found.rows[0];
  if (!row) return null;
  const template = await getAgentTemplate(client, { organizationId: input.organizationId, templateId: row.id });
  return template ? { template, requestHash: row.request_hash } : null;
}

export async function createAgentTemplate(
  client: PoolClient,
  input: {
    organizationId: string;
    actorUserId: string;
    idempotencyKey: string;
    requestHash: string;
    definition: AgentTemplateDefinition;
  },
): Promise<AgentTemplateRecord> {
  try {
    const templateResult = await client.query<{ id: string }>(
      `INSERT INTO agent_templates(organization_id, slug, created_by, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.organizationId, input.definition.metadata.slug, input.actorUserId, input.idempotencyKey, input.requestHash],
    );
    const templateId = templateResult.rows[0].id;
    await insertVersion(client, {
      organizationId: input.organizationId,
      templateId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      definition: input.definition,
    });
    const template = await getAgentTemplate(client, { organizationId: input.organizationId, templateId });
    if (!template) throw new Error("Created agent template could not be read.");
    return template;
  } catch (error) {
    translateWriteError(error);
  }
}

export async function createAgentTemplateVersion(
  client: PoolClient,
  input: {
    organizationId: string;
    templateId: string;
    actorUserId: string;
    idempotencyKey: string;
    requestHash: string;
    definition: AgentTemplateDefinition;
  },
): Promise<AgentTemplateVersionRecord> {
  try {
    return await insertVersion(client, input);
  } catch (error) {
    translateWriteError(error);
  }
}

export async function getAgentTemplateVersionByIdempotency(
  client: PoolClient,
  input: { organizationId: string; actorUserId: string; idempotencyKey: string },
): Promise<{ version: AgentTemplateVersionRecord; requestHash: string } | null> {
  const found = await client.query<{ id: string; request_hash: string }>(
    `SELECT id, request_hash FROM agent_template_versions
     WHERE organization_id = $1 AND created_by = $2 AND idempotency_key = $3`,
    [input.organizationId, input.actorUserId, input.idempotencyKey],
  );
  const row = found.rows[0];
  if (!row) return null;
  const result = await client.query<{
    id: string;
    organization_id: string;
    template_id: string;
    version: string;
    status: AgentTemplateStatus;
    definition: AgentTemplateDefinition;
    created_by: string;
    created_at: Date;
    updated_at: Date;
    published_at: Date | null;
  }>(
    `SELECT id, organization_id, template_id, version, status, definition,
       created_by, created_at, updated_at, published_at
     FROM agent_template_versions WHERE organization_id = $1 AND id = $2`,
    [input.organizationId, row.id],
  );
  const version = result.rows[0];
  return version ? {
    requestHash: row.request_hash,
    version: {
      id: version.id,
      organizationId: version.organization_id,
      templateId: version.template_id,
      version: version.version,
      status: version.status,
      definition: version.definition,
      createdBy: version.created_by,
      createdAt: version.created_at,
      updatedAt: version.updated_at,
      publishedAt: version.published_at,
    },
  } : null;
}

async function insertVersion(
  client: PoolClient,
  input: {
    organizationId: string;
    templateId: string;
    actorUserId: string;
    idempotencyKey: string;
    requestHash: string;
    definition: AgentTemplateDefinition;
  },
): Promise<AgentTemplateVersionRecord> {
  const result = await client.query<{
    id: string;
    organization_id: string;
    template_id: string;
    version: string;
    status: AgentTemplateStatus;
    definition: AgentTemplateDefinition;
    created_by: string;
    created_at: Date;
    updated_at: Date;
    published_at: Date | null;
  }>(
    `INSERT INTO agent_template_versions(
       organization_id, template_id, version, status, definition, image_repository,
       image_digest, runtime_compatibility, created_by, idempotency_key, request_hash
     )
     VALUES ($1, $2, $3, 'draft', $4::jsonb, $5, $6, $7, $8, $9, $10)
     RETURNING id, organization_id, template_id, version, status, definition,
       created_by, created_at, updated_at, published_at`,
    [
      input.organizationId,
      input.templateId,
      input.definition.metadata.version,
      JSON.stringify(input.definition),
      input.definition.image.repository,
      input.definition.image.digest,
      input.definition.runtime.compatibleWith,
      input.actorUserId,
      input.idempotencyKey,
      input.requestHash,
    ],
  );
  const row = result.rows[0];
  return {
    id: row.id,
    organizationId: row.organization_id,
    templateId: row.template_id,
    version: row.version,
    status: row.status,
    definition: row.definition,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

function translateWriteError(error: unknown): never {
  const candidate = typeof error === "object" && error !== null ? error as { code?: unknown; constraint?: unknown } : {};
  if (candidate.code === "23505") {
    if (candidate.constraint === "agent_templates_organization_id_slug_key") {
      throw new AgentTemplateConflictError("An agent template with this slug already exists in this organization.");
    }
    if (candidate.constraint === "agent_template_versions_template_id_version_key") {
      throw new AgentTemplateConflictError();
    }
    throw new AgentTemplateConflictError("Agent template request conflicts with an existing registry entry.");
  }
  if (candidate.code === "23503") throw new AgentTemplateNotFoundError();
  if (candidate.code === "23514") throw new Error("Agent template violates a database constraint.");
  throw error;
}
