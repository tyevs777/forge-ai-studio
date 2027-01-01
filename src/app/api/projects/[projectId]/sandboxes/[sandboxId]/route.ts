import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../../_lib/http";
import { handleSandboxRouteError, serializeSandbox } from "../../../_lib/sandboxes";
import { getProjectSandbox } from "@/server/sandboxes/sandbox-service";

type SandboxItemContext = { params: Promise<{ projectId: string; sandboxId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid() });
const organizationQuerySchema = z.object({ organizationId: z.uuid() });

export async function GET(request: Request, context: SandboxItemContext) {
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
    const sandbox = await getProjectSandbox({
      organizationId: query.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      sandboxId: params.data.sandboxId,
    });
    if (!sandbox) return errorResponse(404, "Sandbox not found.");
    return jsonResponse({ sandbox: serializeSandbox(sandbox) });
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
