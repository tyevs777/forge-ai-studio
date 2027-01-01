import { z } from "zod";
import { authenticate, errorResponse } from "../../../../_lib/http";
import { handleSandboxRouteError } from "../../../../_lib/sandboxes";
import { getProjectSandbox } from "@/server/sandboxes/sandbox-service";

type SandboxPreviewContext = { params: Promise<{ projectId: string; sandboxId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid() });
const querySchema = z.object({ organizationId: z.uuid(), port: z.coerce.number().int().min(1).max(65_535) });

export async function GET(request: Request, context: SandboxPreviewContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const url = new URL(request.url);
    const query = querySchema.safeParse({
      organizationId: url.searchParams.get("organizationId") ?? undefined,
      port: url.searchParams.get("port") ?? undefined,
    });
    if (!query.success) return errorResponse(400, "Invalid request.");
    const sandbox = await getProjectSandbox({
      organizationId: query.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      sandboxId: params.data.sandboxId,
    });
    if (!sandbox) return errorResponse(404, "Sandbox not found.");
    return errorResponse(501, "Authenticated preview gateway is not available yet.");
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
