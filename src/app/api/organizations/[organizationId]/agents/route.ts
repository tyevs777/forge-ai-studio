import { z } from "zod";
import { createAgentSchema } from "@/server/agents/agent-schema";
import { createOrganizationAgent, listOrganizationAgents } from "@/server/agents/agent-service";
import { listAgentTools } from "@/server/agents/tool-catalog";
import {
  authenticate,
  errorResponse,
  handleOrganizationError,
  jsonResponse,
  serializeAgent,
} from "../../_lib/http";

type OrganizationAgentsContext = { params: Promise<{ organizationId: string }> };

const organizationParamsSchema = z.object({ organizationId: z.uuid() });

export async function GET(request: Request, context: OrganizationAgentsContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");

    const params = organizationParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");

    const agents = await listOrganizationAgents({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
    });
    return jsonResponse({ agents: agents.map(serializeAgent), tools: listAgentTools() });
  } catch (error) {
    return handleOrganizationError(error);
  }
}

export async function POST(request: Request, context: OrganizationAgentsContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");

    const params = organizationParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse(400, "Invalid request.");
    }
    const parsed = createAgentSchema.safeParse(body);
    if (!parsed.success) return errorResponse(400, "Invalid request.");

    const agent = await createOrganizationAgent({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      name: parsed.data.name,
      description: parsed.data.description,
      systemPrompt: parsed.data.systemPrompt,
      status: parsed.data.status,
      toolAllowlist: parsed.data.toolAllowlist,
      model: parsed.data.model,
    });
    return jsonResponse({ agent: serializeAgent(agent) }, 201);
  } catch (error) {
    return handleOrganizationError(error);
  }
}
