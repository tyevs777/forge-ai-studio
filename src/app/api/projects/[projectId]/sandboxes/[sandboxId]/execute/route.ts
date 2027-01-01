import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../../../_lib/http";
import {
  handleSandboxRouteError,
  isResponse,
  readSandboxJson,
  serializeOperation,
} from "../../../../_lib/sandboxes";
import { requestSandboxOperation } from "@/server/sandboxes/sandbox-service";
import { executeSandboxRequestSchema } from "@/server/sandboxes/sandbox-schema";

type SandboxExecuteContext = { params: Promise<{ projectId: string; sandboxId: string }> };
const paramsSchema = z.object({ projectId: z.uuid(), sandboxId: z.uuid() });
const requestSchema = executeSandboxRequestSchema.extend({ organizationId: z.uuid() });

export async function POST(request: Request, context: SandboxExecuteContext) {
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
      kind: "execute",
      idempotencyKey,
      command: parsed.data.command,
      options: parsed.data.options,
    });
    return jsonResponse({ operation: serializeOperation(result.operation) }, 202);
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}
