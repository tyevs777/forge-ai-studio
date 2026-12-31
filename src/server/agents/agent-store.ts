import type { PoolClient } from "pg";
import {
  validateAgentStatus,
  validateCreateAgentDefinition,
  validateUpdateAgentDefinition,
  type AgentDefinitionRecord,
  type AgentStatus,
  type AgentToolId,
} from "./agent-rules";
import { isKnownAgentTool } from "./tool-catalog";

export type { AgentDefinitionRecord } from "./agent-rules";

type AgentRow = {
  id: string;
  organization_id: string;
  created_by: string;
  name: string;
  description: string;
  system_prompt: string;
  status: AgentStatus;
  tool_allowlist: string[];
  model: string | null;
  created_at: Date;
  updated_at: Date;
};

const AGENT_COLUMNS =
  "id, organization_id, created_by, name, description, system_prompt, status, tool_allowlist, model, created_at, updated_at";

function errorDetails(error: unknown): { code?: string; constraint?: string } {
  if (typeof error !== "object" || error === null) return {};
  const candidate = error as { code?: unknown; constraint?: unknown };
  return {
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
  };
}

function translateWriteError(error: unknown): never {
  const { code, constraint } = errorDetails(error);
  if (code === "23505") {
    if (constraint === "agent_definitions_organization_id_name_key") {
      throw new Error("An agent with this name already exists in this organization.");
    }
    throw new Error("Agent definition violates a uniqueness constraint.");
  }
  if (code === "23503") throw new Error("Agent definition references a missing record.");
  if (code === "23514") throw new Error("Agent definition violates a database constraint.");
  throw error;
}

function mapAgent(row: AgentRow): AgentDefinitionRecord {
  const allowlist = (row.tool_allowlist ?? []).filter(isKnownAgentTool);
  return {
    id: row.id,
    organizationId: row.organization_id,
    createdBy: row.created_by,
    name: row.name,
    description: row.description,
    systemPrompt: row.system_prompt,
    status: validateAgentStatus(row.status),
    toolAllowlist: allowlist as AgentToolId[],
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAgentDefinitions(
  client: PoolClient,
  input: { organizationId: string },
): Promise<AgentDefinitionRecord[]> {
  const result = await client.query<AgentRow>(
    `SELECT ${AGENT_COLUMNS} FROM agent_definitions
     WHERE organization_id = $1
     ORDER BY updated_at DESC, id DESC`,
    [input.organizationId],
  );
  return result.rows.map(mapAgent);
}

export async function getAgentDefinition(
  client: PoolClient,
  input: { organizationId: string; agentId: string },
): Promise<AgentDefinitionRecord | null> {
  if (typeof input.agentId !== "string" || input.agentId.trim().length === 0) {
    throw new Error("Agent id must be a non-empty string.");
  }
  const result = await client.query<AgentRow>(
    `SELECT ${AGENT_COLUMNS} FROM agent_definitions
     WHERE organization_id = $1 AND id = $2
     LIMIT 1`,
    [input.organizationId, input.agentId],
  );
  const row = result.rows[0];
  return row ? mapAgent(row) : null;
}

export async function createAgentDefinition(
  client: PoolClient,
  input: {
    organizationId: string;
    createdBy: string;
    name: string;
    description: string;
    systemPrompt: string;
    status: AgentStatus;
    toolAllowlist: AgentToolId[];
    model: string | null;
  },
): Promise<AgentDefinitionRecord> {
  const definition = validateCreateAgentDefinition({
    name: input.name,
    description: input.description,
    systemPrompt: input.systemPrompt,
    status: input.status,
    toolAllowlist: input.toolAllowlist,
    model: input.model,
  });
  try {
    const result = await client.query<AgentRow>(
      `INSERT INTO agent_definitions(
         organization_id, created_by, name, description, system_prompt, status, tool_allowlist, model
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${AGENT_COLUMNS}`,
      [
        input.organizationId,
        input.createdBy,
        definition.name,
        definition.description,
        definition.systemPrompt,
        definition.status,
        definition.toolAllowlist,
        definition.model,
      ],
    );
    return mapAgent(result.rows[0]);
  } catch (error) {
    translateWriteError(error);
  }
}

export async function updateAgentDefinition(
  client: PoolClient,
  input: {
    organizationId: string;
    agentId: string;
    name?: string;
    description?: string;
    systemPrompt?: string;
    status?: AgentStatus;
    toolAllowlist?: AgentToolId[];
    model?: string | null;
  },
): Promise<AgentDefinitionRecord | null> {
  if (typeof input.agentId !== "string" || input.agentId.trim().length === 0) {
    throw new Error("Agent id must be a non-empty string.");
  }
  const update = validateUpdateAgentDefinition(input);
  const assignments: string[] = [];
  const values: unknown[] = [input.organizationId, input.agentId];
  if (update.name !== undefined) {
    values.push(update.name);
    assignments.push(`name = $${values.length}`);
  }
  if (update.description !== undefined) {
    values.push(update.description);
    assignments.push(`description = $${values.length}`);
  }
  if (update.systemPrompt !== undefined) {
    values.push(update.systemPrompt);
    assignments.push(`system_prompt = $${values.length}`);
  }
  if (update.status !== undefined) {
    values.push(update.status);
    assignments.push(`status = $${values.length}`);
  }
  if (update.toolAllowlist !== undefined) {
    values.push(update.toolAllowlist);
    assignments.push(`tool_allowlist = $${values.length}`);
  }
  if (update.model !== undefined) {
    values.push(update.model);
    assignments.push(`model = $${values.length}`);
  }
  assignments.push("updated_at = now()");
  try {
    const result = await client.query<AgentRow>(
      `UPDATE agent_definitions
       SET ${assignments.join(", ")}
       WHERE organization_id = $1 AND id = $2
       RETURNING ${AGENT_COLUMNS}`,
      values,
    );
    const row = result.rows[0];
    return row ? mapAgent(row) : null;
  } catch (error) {
    translateWriteError(error);
  }
}

export async function deleteAgentDefinition(
  client: PoolClient,
  input: { organizationId: string; agentId: string },
): Promise<boolean> {
  if (typeof input.agentId !== "string" || input.agentId.trim().length === 0) {
    throw new Error("Agent id must be a non-empty string.");
  }
  const result = await client.query(
    "DELETE FROM agent_definitions WHERE organization_id = $1 AND id = $2",
    [input.organizationId, input.agentId],
  );
  return (result.rowCount ?? 0) > 0;
}
