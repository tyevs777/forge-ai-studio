import { z } from "zod";
import { createAgentTemplateRequestSchema } from "@/server/agent-templates/template-schema";
import { createOrganizationAgentTemplateVersion } from "@/server/agent-templates/template-service";
import { authenticate, errorResponse } from "../../../../_lib/http";
import {
  handleAgentTemplateError,
  jsonResponse,
  serializeTemplateVersion,
  templateValidationResponse,
} from "../../_lib/http";

type VersionsContext = { params: Promise<{ organizationId: string; templateId: string }> };
const paramsSchema = z.object({ organizationId: z.uuid(), templateId: z.uuid() });

export async function POST(request: Request, context: VersionsContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (!idempotencyKey) return errorResponse(400, "Idempotency-Key is required.");
    let body: unknown;
    try { body = await request.json(); } catch { return errorResponse(400, "Invalid request."); }
    const parsed = createAgentTemplateRequestSchema.safeParse(body);
    if (!parsed.success) return templateValidationResponse(parsed.error);
    const version = await createOrganizationAgentTemplateVersion({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      templateId: params.data.templateId,
      idempotencyKey,
      definition: parsed.data.definition,
    });
    return jsonResponse({ version: serializeTemplateVersion(version) }, 201);
  } catch (error) {
    return handleAgentTemplateError(error);
  }
}
