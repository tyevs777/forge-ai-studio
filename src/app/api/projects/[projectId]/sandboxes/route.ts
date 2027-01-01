import { z } from "zod";
import { authenticate, errorResponse, jsonResponse } from "../../_lib/http";
import {
  handleSandboxRouteError,
  isResponse,
  readSandboxJson,
  serializeOperation,
  serializeSandbox,
} from "../../_lib/sandboxes";
import { createSandbox, listProjectSandboxes } from "@/server/sandboxes/sandbox-service";
import { sandboxProfileSchema } from "@/server/sandboxes/sandbox-schema";

type SandboxCollectionContext = { params: Promise<{ projectId: string }> };
const projectParamsSchema = z.object({ projectId: z.uuid() });
const organizationQuerySchema = z.object({ organizationId: z.uuid() });
const createRequestSchema = z.object({
  organizationId: z.uuid(),
  profile: sandboxProfileSchema,
});

export async function GET(request: Request, context: SandboxCollectionContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = projectParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const url = new URL(request.url);
    const query = organizationQuerySchema.safeParse({
      organizationId: url.searchParams.get("organizationId") ?? undefined,
    });
    if (!query.success) return errorResponse(400, "Invalid request.");
    const sandboxes = await listProjectSandboxes({
      organizationId: query.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
    });
    return jsonResponse({ sandboxes: sandboxes.map(serializeSandbox) });
  } catch (error) {
    return handleSandboxRouteError(error);
  }
}

export async function POST(request: Request, context: SandboxCollectionContext) {
  try {
    const principal = await authenticate(request);
    if (!principal) return errorResponse(401, "Unauthorized.");
    const params = projectParamsSchema.safeParse(await context.params);
    if (!params.success) return errorResponse(400, "Invalid request.");
    const body = await readSandboxJson(request);
    if (isResponse(body)) return body;
    const parsed = createRequestSchema.safeParse(body);
    if (!parsed.success) return errorResponse(400, "Invalid request.");
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (!idempotencyKey) return errorResponse(400, "Idempotency-Key is required.");
    const result = await createSandbox({
      organizationId: parsed.data.organizationId,
      actorUserId: principal.userId,
      projectId: params.data.projectId,
      profile: parsed.data.profile,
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
