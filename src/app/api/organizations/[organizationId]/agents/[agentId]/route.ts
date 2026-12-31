import { z } from "zod";
import { updateAgentSchema } from "@/server/agents/agent-schema";
import {
  deleteOrganizationAgent,
  getOrganizationAgent,
  updateOrganizationAgent,
} from "@/server/agents/agent-service";
import {
  authenticate,
  errorResponse,
  handleOrganizationError,
  jsonResponse,
  serializeAgent,
} from "../../../_lib/http";

type OrganizationAgentContext = { params: Promise<{ organizationId: string; agentId: string }> };

const agentParamsSchema = z.object({ organizationId: z.uuid(), agentId: z.uuid() });

export async function GET(request: Request, context: OrganizationAgentContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");

    const params = agentParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");

    const agent = await getOrganizationAgent({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      agentId: params.data.agentId,
    });
    if (!agent) return errorResponse(404, "Agent not found.");
    return jsonResponse({ agent: serializeAgent(agent) });
  } catch (error) {
    return handleOrganizationError(error);
  }
}

export async function PATCH(request: Request, context: OrganizationAgentContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");

    const params = agentParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse(400, "Invalid request.");
    }
    const parsed = updateAgentSchema.safeParse(body);
    if (!parsed.success) return errorResponse(400, "Invalid request.");

    const agent = await updateOrganizationAgent({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      agentId: params.data.agentId,
      name: parsed.data.name,
      description: parsed.data.description,
      systemPrompt: parsed.data.systemPrompt,
      status: parsed.data.status,
      toolAllowlist: parsed.data.toolAllowlist,
      model: parsed.data.model,
    });
    if (!agent) return errorResponse(404, "Agent not found.");
    return jsonResponse({ agent: serializeAgent(agent) });
  } catch (error) {
    return handleOrganizationError(error);
  }
}

export async function DELETE(request: Request, context: OrganizationAgentContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");

    const params = agentParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");

    const deleted = await deleteOrganizationAgent({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      agentId: params.data.agentId,
    });
    if (!deleted) return errorResponse(404, "Agent not found.");
    return jsonResponse({ deleted: true });
  } catch (error) {
    return handleOrganizationError(error);
  }
}
