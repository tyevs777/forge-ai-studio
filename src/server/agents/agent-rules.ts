import { isKnownAgentTool, type AgentToolId } from "./tool-catalog";

export type { AgentToolId };

export const AGENT_NAME_MAX_CHARS = 120;
export const AGENT_DESCRIPTION_MAX_CHARS = 2000;
export const AGENT_SYSTEM_PROMPT_MAX_CHARS = 16_000;
export const AGENT_MODEL_MAX_CHARS = 200;
export const AGENT_MAX_TOOLS = 16;

export type AgentStatus = "draft" | "active" | "archived";

export type AgentDefinitionRecord = {
  id: string;
  organizationId: string;
  createdBy: string;
  name: string;
  description: string;
  systemPrompt: string;
  status: AgentStatus;
  toolAllowlist: AgentToolId[];
  model: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateAgentDefinition = {
  name: string;
  description: string;
  systemPrompt: string;
  status: AgentStatus;
  toolAllowlist: AgentToolId[];
  model: string | null;
};

export type UpdateAgentDefinition = Partial<Omit<CreateAgentDefinition, "model">> & { model?: string | null };

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function characterLength(value: string): number {
  return Array.from(value).length;
}

function validateText(value: unknown, field: string, maxChars: number, options?: { allowEmpty?: boolean }): string {
  if (typeof value !== "string") throw new Error(`${field} must be a string.`);
  if (CONTROL_CHARACTER_PATTERN.test(value)) throw new Error(`${field} contains unsupported characters.`);
  if (characterLength(value) > maxChars) throw new Error(`${field} must not exceed ${maxChars} characters.`);
  if (!options?.allowEmpty && value.trim().length === 0) throw new Error(`${field} must not be blank.`);
  return value;
}

export function validateAgentName(value: unknown): string {
  return validateText(value, "Agent name", AGENT_NAME_MAX_CHARS);
}

export function validateAgentDescription(value: unknown): string {
  return validateText(value, "Agent description", AGENT_DESCRIPTION_MAX_CHARS, { allowEmpty: true });
}

export function validateAgentSystemPrompt(value: unknown): string {
  return validateText(value, "Agent system prompt", AGENT_SYSTEM_PROMPT_MAX_CHARS);
}

export function validateAgentModel(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return validateText(value, "Agent model", AGENT_MODEL_MAX_CHARS);
}

export function validateAgentStatus(value: unknown): AgentStatus {
  if (value !== "draft" && value !== "active" && value !== "archived") {
    throw new Error("Agent status must be draft, active or archived.");
  }
  return value;
}

/**
 * Validates an untrusted tool allowlist. Only server-catalog tool IDs are
 * accepted, duplicates are rejected and the list stays bounded.
 */
export function validateAgentToolAllowlist(value: unknown): AgentToolId[] {
  if (!Array.isArray(value)) throw new Error("Agent tool allowlist must be an array.");
  if (value.length > AGENT_MAX_TOOLS) {
    throw new Error(`Agent tool allowlist must contain at most ${AGENT_MAX_TOOLS} tools.`);
  }
  const tools: AgentToolId[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isKnownAgentTool(entry)) throw new Error(`Unknown agent tool: ${String(entry)}`);
    if (seen.has(entry)) throw new Error("Agent tool allowlist must not contain duplicates.");
    seen.add(entry);
    tools.push(entry);
  }
  return tools;
}

export function validateCreateAgentDefinition(input: {
  name: unknown;
  description: unknown;
  systemPrompt: unknown;
  status: unknown;
  toolAllowlist: unknown;
  model: unknown;
}): CreateAgentDefinition {
  if (typeof input !== "object" || input === null) throw new Error("Agent definition is required.");
  return {
    name: validateAgentName(input.name),
    description: validateAgentDescription(input.description),
    systemPrompt: validateAgentSystemPrompt(input.systemPrompt),
    status: validateAgentStatus(input.status),
    toolAllowlist: validateAgentToolAllowlist(input.toolAllowlist),
    model: validateAgentModel(input.model),
  };
}

export function validateUpdateAgentDefinition(input: {
  name?: unknown;
  description?: unknown;
  systemPrompt?: unknown;
  status?: unknown;
  toolAllowlist?: unknown;
  model?: unknown;
}): UpdateAgentDefinition {
  if (typeof input !== "object" || input === null) throw new Error("Agent definition update is required.");
  const update: UpdateAgentDefinition = {};
  let provided = 0;
  if (input.name !== undefined) {
    update.name = validateAgentName(input.name);
    provided += 1;
  }
  if (input.description !== undefined) {
    update.description = validateAgentDescription(input.description);
    provided += 1;
  }
  if (input.systemPrompt !== undefined) {
    update.systemPrompt = validateAgentSystemPrompt(input.systemPrompt);
    provided += 1;
  }
  if (input.status !== undefined) {
    update.status = validateAgentStatus(input.status);
    provided += 1;
  }
  if (input.toolAllowlist !== undefined) {
    update.toolAllowlist = validateAgentToolAllowlist(input.toolAllowlist);
    provided += 1;
  }
  if (input.model !== undefined) {
    update.model = validateAgentModel(input.model);
    provided += 1;
  }
  if (provided === 0) throw new Error("At least one agent definition field is required.");
  return update;
}
