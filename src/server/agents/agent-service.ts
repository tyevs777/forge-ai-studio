import "server-only";
import { withAuthorizedTenantTransaction } from "../auth/tenant-authorization";
import { writeAuditLog } from "../audit/audit-store";
import {
  createAgentDefinition as createAgent,
  deleteAgentDefinition as deleteAgent,
  getAgentDefinition as getAgent,
  listAgentDefinitions as listAgents,
  updateAgentDefinition as updateAgent,
  type AgentDefinitionRecord,
} from "./agent-store";
import { validateCreateAgentDefinition, validateUpdateAgentDefinition } from "./agent-rules";

export type { AgentDefinitionRecord } from "./agent-store";

export async function listOrganizationAgents(input: {
  organizationId: string;
  actorUserId: string;
}): Promise<AgentDefinitionRecord[]> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:read", (client) =>
    listAgents(client, { organizationId: input.organizationId }),
  );
}

export async function getOrganizationAgent(input: {
  organizationId: string;
  actorUserId: string;
  agentId: string;
}): Promise<AgentDefinitionRecord | null> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:read", (client) =>
    getAgent(client, { organizationId: input.organizationId, agentId: input.agentId }),
  );
}

export async function createOrganizationAgent(input: {
  organizationId: string;
  actorUserId: string;
  name: string;
  description: string;
  systemPrompt: string;
  status: "draft" | "active" | "archived";
  toolAllowlist: string[];
  model: string | null;
}): Promise<AgentDefinitionRecord> {
  const definition = validateCreateAgentDefinition({
    name: input.name,
    description: input.description,
    systemPrompt: input.systemPrompt,
    status: input.status,
    toolAllowlist: input.toolAllowlist,
    model: input.model,
  });
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:manage", async (client) => {
    const agent = await createAgent(client, {
      organizationId: input.organizationId,
      createdBy: input.actorUserId,
      ...definition,
    });
    await writeAuditLog(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "agent.created",
      resourceType: "agent_definition",
      resourceId: agent.id,
      metadata: { name: agent.name, status: agent.status, tools: agent.toolAllowlist },
    });
    return agent;
  });
}

export async function updateOrganizationAgent(input: {
  organizationId: string;
  actorUserId: string;
  agentId: string;
  name?: string;
  description?: string;
  systemPrompt?: string;
  status?: "draft" | "active" | "archived";
  toolAllowlist?: string[];
  model?: string | null;
}): Promise<AgentDefinitionRecord | null> {
  const update = validateUpdateAgentDefinition(input);
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:manage", async (client) => {
    const agent = await updateAgent(client, {
      organizationId: input.organizationId,
      agentId: input.agentId,
      ...update,
    });
    if (agent) {
      await writeAuditLog(client, {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: "agent.updated",
        resourceType: "agent_definition",
        resourceId: agent.id,
        metadata: { name: agent.name, status: agent.status, tools: agent.toolAllowlist },
      });
    }
    return agent;
  });
}

export async function deleteOrganizationAgent(input: {
  organizationId: string;
  actorUserId: string;
  agentId: string;
}): Promise<boolean> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "agent:manage", async (client) => {
    const deleted = await deleteAgent(client, {
      organizationId: input.organizationId,
      agentId: input.agentId,
    });
    if (deleted) {
      await writeAuditLog(client, {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: "agent.deleted",
        resourceType: "agent_definition",
        resourceId: input.agentId,
        metadata: {},
      });
    }
    return deleted;
  });
}
