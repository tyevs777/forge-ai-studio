import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../../../_lib/http";
import { handleSandboxRouteError } from "../../../../_lib/sandboxes";
import { getProjectSandboxMetrics } from "@/server/sandboxes/sandbox-service";

type SandboxMetricsContext = { params: Promise<{ projectId: string; sandboxId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid() });
const organizationQuerySchema = z.object({ organizationId: z.uuid() });

export async function GET(request: Request, context: SandboxMetricsContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const url = new URL(request.url);
    const query = organizationQuerySchema.safeParse({
      organizationId: url.searchParams.get("organizationId") ?? undefined,
    });
    if (!query.success) return errorResponse(400, "Invalid request.");
    const metrics = await getProjectSandboxMetrics({
      organizationId: query.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      sandboxId: params.data.sandboxId,
    });
    if (!metrics) return errorResponse(404, "Sandbox not found.");
    return jsonResponse({ metrics });
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
