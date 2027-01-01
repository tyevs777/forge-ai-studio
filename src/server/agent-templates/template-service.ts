import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { writeAuditLog } from "../audit/audit-store";
import { withAuthorizedTenantTransaction } from "../auth/tenant-authorization";
import {
  createAgentTemplate as insertAgentTemplate,
  createAgentTemplateVersion as insertAgentTemplateVersion,
  getAgentTemplate as selectAgentTemplate,
  getAgentTemplateByIdempotency,
  listAgentTemplates as selectAgentTemplates,
  getAgentTemplateVersionByIdempotency,
  AgentTemplateConflictError,
  AgentTemplateIdempotencyConflictError,
  AgentTemplateNotFoundError,
  type AgentTemplateRecord,
  type AgentTemplateVersionRecord,
} from "./template-store";
import { validateAgentTemplateDefinition, type AgentTemplateDefinition } from "./template-schema";

function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function assertIdempotencyKey(value: string): void {
  if (value.length < 1 || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("Idempotency-Key must contain 1 to 128 printable characters.");
  }
}

async function lockIdempotencyKey(client: PoolClient, organizationId: string, actorUserId: string, key: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`agent-template:${organizationId}:${actorUserId}:${key}`]);
}

export async function createOrganizationAgentTemplate(input: {
  organizationId: string;
  actorUserId: string;
  idempotencyKey: string;
  definition: unknown;
}): Promise<AgentTemplateRecord> {
  assertIdempotencyKey(input.idempotencyKey);
  const definition = validateAgentTemplateDefinition(input.definition);
  const requestHash = hashRequest({ definition });
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:manage", async (client) => {
    await lockIdempotencyKey(client, input.organizationId, input.actorUserId, input.idempotencyKey);
    const existing = await getAgentTemplateByIdempotency(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) {
      if (existing.requestHash !== requestHash) throw new AgentTemplateIdempotencyConflictError();
      return existing.template;
    }
    const template = await insertAgentTemplate(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      definition,
    });
    await writeAuditLog(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "agent_template.created",
      resourceType: "agent_template",
      resourceId: template.id,
      metadata: { slug: template.slug, version: definition.metadata.version },
    });
    return template;
  });
}

export async function createOrganizationAgentTemplateVersion(input: {
  organizationId: string;
  actorUserId: string;
  templateId: string;
  idempotencyKey: string;
  definition: unknown;
}): Promise<AgentTemplateVersionRecord> {
  assertIdempotencyKey(input.idempotencyKey);
  const definition = validateAgentTemplateDefinition(input.definition);
  const requestHash = hashRequest({ definition });
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:manage", async (client) => {
    await lockIdempotencyKey(client, input.organizationId, input.actorUserId, input.idempotencyKey);
    const existing = await getAgentTemplateVersionByIdempotency(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
    });
    if (existing) {
      if (existing.requestHash !== requestHash || existing.version.templateId !== input.templateId) {
        throw new AgentTemplateIdempotencyConflictError();
      }
      return existing.version;
    }
    const template = await selectAgentTemplate(client, {
      organizationId: input.organizationId,
      templateId: input.templateId,
    });
    if (!template) throw new AgentTemplateNotFoundError();
    if (definition.metadata.slug !== template.slug) {
      throw new AgentTemplateConflictError("Agent template version slug must match its registry entry.");
    }
    const version = await insertAgentTemplateVersion(client, {
      organizationId: input.organizationId,
      templateId: input.templateId,
      actorUserId: input.actorUserId,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      definition,
    });
    await writeAuditLog(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "agent_template.version_created",
      resourceType: "agent_template_version",
      resourceId: version.id,
      metadata: { slug: template.slug, version: version.version },
    });
    return version;
  });
}

export async function validateOrganizationAgentTemplateVersion(input: {
  organizationId: string;
  actorUserId: string;
  templateId: string;
  version: string;
}): Promise<AgentTemplateVersionRecord | null> {
  const template = await getOrganizationAgentTemplate(input);
  if (!template) return null;
  const version = template.versions.find((entry) => entry.version === input.version);
  if (!version) return null;
  return { ...version, definition: validateAgentTemplateDefinition(version.definition) };
}

export async function listOrganizationAgentTemplates(input: {
  organizationId: string;
  actorUserId: string;
}): Promise<AgentTemplateRecord[]> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:read", (client) =>
    selectAgentTemplates(client, { organizationId: input.organizationId }),
  );
}

export async function getOrganizationAgentTemplate(input: {
  organizationId: string;
  actorUserId: string;
  templateId: string;
}): Promise<AgentTemplateRecord | null> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:read", (client) =>
    selectAgentTemplate(client, { organizationId: input.organizationId, templateId: input.templateId }),
  );
}

export function validateDefinition(value: unknown): AgentTemplateDefinition {
  return validateAgentTemplateDefinition(value);
}

export { AgentTemplateConflictError, AgentTemplateIdempotencyConflictError, AgentTemplateNotFoundError };
