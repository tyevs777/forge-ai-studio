import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../../../_lib/http";
import {
  handleSandboxRouteError,
  isResponse,
  readSandboxJson,
  serializeOperation,
  serializeSandbox,
} from "../../../../_lib/sandboxes";
import { requestSandboxOperation } from "@/server/sandboxes/sandbox-service";

type SandboxActionContext = { params: Promise<{ projectId: string; sandboxId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid() });
const requestSchema = z.object({
  organizationId: z.uuid(),
  action: z.enum(["start", "stop", "restart", "destroy"]),
});

export async function POST(request: Request, context: SandboxActionContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const body = await readSandboxJson(request);
    if (isResponse(body)) return body;
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return errorResponse(400, "Invalid request.");
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (!idempotencyKey) return errorResponse(400, "Idempotency-Key is required.");
    const result = await requestSandboxOperation({
      organizationId: parsed.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      sandboxId: params.data.sandboxId,
      kind: parsed.data.action,
      idempotencyKey,
    });
    return jsonResponse({
      sandbox: serializeSandbox(result.sandbox),
      operation: serializeOperation(result.operation),
    }, 202);
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
