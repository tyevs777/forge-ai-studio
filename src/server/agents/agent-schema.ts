import { z } from "zod";
import { AGENT_TOOL_IDS } from "./tool-catalog";

export const agentStatusSchema = z.enum(["draft", "active", "archived"]);
export const agentToolSchema = z.enum(AGENT_TOOL_IDS as unknown as [string, ...string[]]);

export const createAgentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(""),
  systemPrompt: z.string().min(1).max(16000),
  status: agentStatusSchema.default("draft"),
  toolAllowlist: z.array(agentToolSchema).max(16).default([]),
  model: z.string().trim().min(1).max(200).nullable().default(null),
});

export const updateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000),
    systemPrompt: z.string().min(1).max(16000),
    status: agentStatusSchema,
    toolAllowlist: z.array(agentToolSchema).max(16),
    model: z.string().trim().min(1).max(200).nullable(),
  })
  .partial();

export type CreateAgentInput = z.infer<typeof createAgentSchema>;
export type UpdateAgentInput = z.infer<typeof updateAgentSchema>;
