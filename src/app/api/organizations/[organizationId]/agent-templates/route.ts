import { z } from "zod";
import { createAgentTemplateRequestSchema } from "@/server/agent-templates/template-schema";
import {
  createOrganizationAgentTemplate,
  listOrganizationAgentTemplates,
} from "@/server/agent-templates/template-service";
import {
  authenticate,
  errorResponse,
} from "../../_lib/http";
import { handleAgentTemplateError, jsonResponse, serializeTemplate, templateValidationResponse } from "./_lib/http";

type TemplatesContext = { params: Promise<{ organizationId: string }> };
const organizationParamsSchema = z.object({ organizationId: z.uuid() });

export async function GET(request: Request, context: TemplatesContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = organizationParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const templates = await listOrganizationAgentTemplates({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
    });
    return jsonResponse({ templates: templates.map(serializeTemplate) });
  } catch (error) {
    return handleAgentTemplateError(error);
  }
}

export async function POST(request: Request, context: TemplatesContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = organizationParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (!idempotencyKey) return errorResponse(400, "Idempotency-Key is required.");
    let body: unknown;
    try { body = await request.json(); } catch { return errorResponse(400, "Invalid request."); }
    const parsed = createAgentTemplateRequestSchema.safeParse(body);
    if (!parsed.success) return templateValidationResponse(parsed.error);
    const template = await createOrganizationAgentTemplate({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      idempotencyKey,
      definition: parsed.data.definition,
    });
    return jsonResponse({ template: serializeTemplate(template) }, 201);
  } catch (error) {
    return handleAgentTemplateError(error);
  }
}
