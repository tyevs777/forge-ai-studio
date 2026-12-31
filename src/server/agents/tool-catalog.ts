import type { OrganizationAction } from "../auth/authorization";

/**
 * Server-owned catalog of tools an agent definition may allowlist. Clients can
 * request a subset of these IDs; unknown IDs are rejected. Execution of the
 * tools themselves is future work (server-side tool loop); the catalog maps
 * every tool to the organization permission a caller would need to run it.
 */
export const AGENT_TOOL_CATALOG = {
  "project.read": { permission: "project:read", description: "List and view projects in the organization." },
  "project.create": { permission: "project:create", description: "Create projects in the organization." },
  "project_file.read": { permission: "project:read", description: "Read project file metadata and content." },
  "project_file.write": { permission: "project:update", description: "Create, update or delete project files." },
  "ai.chat": { permission: "ai:chat", description: "Send chat requests through the AI gateway." },
} as const satisfies Record<string, { permission: OrganizationAction; description: string }>;

export type AgentToolId = keyof typeof AGENT_TOOL_CATALOG;
export type AgentTool = { id: AgentToolId; permission: OrganizationAction; description: string };

export const AGENT_TOOL_IDS = Object.keys(AGENT_TOOL_CATALOG) as AgentToolId[];

export function listAgentTools(): AgentTool[] {
  return AGENT_TOOL_IDS.map((id) => ({ id, ...AGENT_TOOL_CATALOG[id] }));
}

export function isKnownAgentTool(value: unknown): value is AgentToolId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(AGENT_TOOL_CATALOG, value);
}

export function agentToolPermission(toolId: AgentToolId): OrganizationAction {
  return AGENT_TOOL_CATALOG[toolId].permission;
}
