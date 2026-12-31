import { z } from "zod";
import { getAuthenticatedPrincipal, type AuthenticatedPrincipal } from "@/server/auth/provider";
import type { OrganizationMember, OrganizationSummary, UserOrganization } from "@/server/organizations/membership-service";
import type { AgentDefinitionRecord } from "@/server/agents/agent-service";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

export function errorResponse(status: number, message: string): Response {
  return jsonResponse({ error: message }, status);
}

export async function authenticate(request: Request): Promise<AuthenticatedPrincipal | null> {
  return getAuthenticatedPrincipal(request);
}

export function serializeOrganization(organization: OrganizationSummary) {
  return { id: organization.id, name: organization.name, slug: organization.slug };
}

export function serializeUserOrganization(organization: UserOrganization) {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    role: organization.role,
  };
}

export function serializeMember(member: OrganizationMember) {
  return {
    userId: member.userId,
    email: member.email,
    displayName: member.displayName,
    role: member.role,
    status: member.status,
    createdAt: member.createdAt.toISOString(),
  };
}

export function serializeAgent(agent: AgentDefinitionRecord) {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    status: agent.status,
    toolAllowlist: agent.toolAllowlist,
    model: agent.model,
    createdBy: agent.createdBy,
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
  };
}

const CONFLICT_PATTERN = /already in use|already a member|already the owner|already an owner|already exists|Cannot (?:change|remove)/i;
const NOT_FOUND_PATTERN = /not found|does not exist|no active user/i;

export function handleOrganizationError(error: unknown): Response {
  if (error instanceof z.ZodError) return errorResponse(400, "Invalid request.");
  if (error instanceof Error) {
    if (error.message.startsWith("Forbidden")) return errorResponse(403, "Forbidden.");
    if (CONFLICT_PATTERN.test(error.message)) return errorResponse(409, error.message);
    if (NOT_FOUND_PATTERN.test(error.message)) return errorResponse(404, error.message);
  }
  return errorResponse(500, "Internal server error.");
}
