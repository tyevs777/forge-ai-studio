import { z } from "zod";
import { getOrganizationAgentTemplate } from "@/server/agent-templates/template-service";
import { authenticate, errorResponse } from "../../../_lib/http";
import { handleAgentTemplateError, jsonResponse, serializeTemplate } from "../_lib/http";

type TemplateContext = { params: Promise<{ organizationId: string; templateId: string }> };
const paramsSchema = z.object({ organizationId: z.uuid(), templateId: z.uuid() });

export async function GET(request: Request, context: TemplateContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const template = await getOrganizationAgentTemplate({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      templateId: params.data.templateId,
    });
    if (!template) return errorResponse(404, "Agent template not found.");
    return jsonResponse({ template: serializeTemplate(template) });
  } catch (error) {
    return handleAgentTemplateError(error);
  }
}
