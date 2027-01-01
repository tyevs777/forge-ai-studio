import { z } from "zod";
import { errorResponse, jsonResponse } from "./http";
import {
  SandboxConfigurationError,
  SandboxIdempotencyConflictError,
  SandboxNotFoundError,
  SandboxOperationStateError,
  SandboxStateConflictError,
  SandboxProfileUnavailableError,
  SandboxValidationError,
} from "@/server/sandboxes/sandbox-service";
import { InvalidSandboxTransitionError } from "@/server/sandboxes/sandbox-lifecycle";
import { SandboxProviderError } from "@/server/sandboxes/sandbox-provider";
import type { ResourceLimits } from "@/server/sandboxes/sandbox-schema";

export async function readSandboxJson(request: Request, maxBytes = 16_384): Promise<unknown | Response> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return errorResponse(413, "Request body is too large.");
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return errorResponse(400, "Invalid request.");
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return errorResponse(413, "Request body is too large.");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return errorResponse(400, "Invalid request.");
  }
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export function handleSandboxRouteError(error: unknown): Response {
  if (error instanceof z.ZodError || error instanceof SandboxValidationError) {
    return errorResponse(400, "Invalid request.");
  }
  if (error instanceof SandboxNotFoundError) return errorResponse(404, "Sandbox not found.");
  if (error instanceof SandboxIdempotencyConflictError || error instanceof InvalidSandboxTransitionError ||
      error instanceof SandboxOperationStateError || error instanceof SandboxStateConflictError) {
    return errorResponse(409, error.message);
  }
  if (error instanceof SandboxProfileUnavailableError || error instanceof SandboxConfigurationError) {
    return errorResponse(503, error.message);
  }
  if (error instanceof SandboxProviderError) return errorResponse(503, "Sandbox runtime is unavailable.");
  if (error instanceof Error && error.message.startsWith("Forbidden")) {
    return errorResponse(403, "Forbidden.");
  }
  return errorResponse(500, "Internal server error.");
}

export function serializeSandbox(sandbox: {
  id: string;
  organizationId: string;
  projectId: string;
  profile: string;
  provider: string;
  status: string;
  resourceLimits: ResourceLimits;
  failureReason: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: sandbox.id,
    organizationId: sandbox.organizationId,
    projectId: sandbox.projectId,
    profile: sandbox.profile,
    provider: sandbox.provider,
    status: sandbox.status,
    resourceLimits: sandbox.resourceLimits,
    failureReason: sandbox.failureReason,
    expiresAt: sandbox.expiresAt.toISOString(),
    createdAt: sandbox.createdAt.toISOString(),
    updatedAt: sandbox.updatedAt.toISOString(),
  };
}

export function serializeOperation(operation: {
  id: string;
  sandboxId: string;
  kind: string;
  status: string;
  result: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}) {
  return {
    id: operation.id,
    sandboxId: operation.sandboxId,
    kind: operation.kind,
    status: operation.status,
    result: operation.result,
    errorCode: operation.errorCode,
    createdAt: operation.createdAt.toISOString(),
    updatedAt: operation.updatedAt.toISOString(),
    completedAt: operation.completedAt?.toISOString() ?? null,
  };
}

export { jsonResponse };
