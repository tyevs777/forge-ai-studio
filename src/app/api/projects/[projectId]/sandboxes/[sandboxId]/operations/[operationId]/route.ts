import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../../../../_lib/http";
import { handleSandboxRouteError, serializeOperation } from "../../../../../_lib/sandboxes";
import { getProjectSandboxOperation } from "@/server/sandboxes/sandbox-service";

type SandboxOperationContext = { params: Promise<{ projectId: string; sandboxId: string; operationId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid(), operationId: z.uuid() });
const organizationQuerySchema = z.object({ organizationId: z.uuid() });

export async function GET(request: Request, context: SandboxOperationContext) {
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
    const operation = await getProjectSandboxOperation({
      organizationId: query.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      sandboxId: params.data.sandboxId,
      operationId: params.data.operationId,
    });
    if (!operation) return errorResponse(404, "Sandbox operation not found.");
    return jsonResponse({ operation: serializeOperation(operation) });
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
