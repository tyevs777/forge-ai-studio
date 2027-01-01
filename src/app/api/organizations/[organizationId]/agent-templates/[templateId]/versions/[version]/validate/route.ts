import { z } from "zod";
import {
  validateOrganizationAgentTemplateVersion,
} from "@/server/agent-templates/template-service";
import { authenticate, errorResponse } from "../../../../../../_lib/http";
import { handleAgentTemplateError, jsonResponse, serializeTemplateVersion } from "../../../../_lib/http";

type ValidateContext = {
  params: Promise<{ organizationId: string; templateId: string; version: string }>;
};
const paramsSchema = z.object({
  organizationId: z.uuid(),
  templateId: z.uuid(),
  version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/),
});

export async function POST(request: Request, context: ValidateContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const version = await validateOrganizationAgentTemplateVersion({
      organizationId: params.data.organizationId,
      actorUserId: principal.userId,
      templateId: params.data.templateId,
      version: params.data.version,
    });
    if (!version) return errorResponse(404, "Agent template version not found.");
    return jsonResponse({
      valid: true,
      status: version.status,
      runtimeCompatibility: version.definition.runtime.compatibleWith,
      provisioningAvailable: version.status === "published" &&
        version.definition.runtime.compatibleWith.includes("docker"),
      version: serializeTemplateVersion(version),
    });
  } catch (error) {
    return handleAgentTemplateError(error);
  }
}
