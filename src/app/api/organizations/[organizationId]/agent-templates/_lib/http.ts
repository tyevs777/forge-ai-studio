import { z } from "zod";
import { errorResponse, jsonResponse } from "../../../_lib/http";
import {
  AgentTemplateConflictError,
  AgentTemplateIdempotencyConflictError,
  AgentTemplateNotFoundError,
} from "@/server/agent-templates/template-service";

export function templateValidationResponse(error: z.ZodError): Response {
  return jsonResponse({
    error: "Invalid agent template definition.",
    issues: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  }, 400);
}

export function handleAgentTemplateError(error: unknown): Response {
  if (error instanceof z.ZodError) return templateValidationResponse(error);
  if (error instanceof AgentTemplateNotFoundError) return errorResponse(404, "Agent template not found.");
  if (
    error instanceof AgentTemplateConflictError ||
    error instanceof AgentTemplateIdempotencyConflictError
  ) return errorResponse(409, error.message);
  if (error instanceof Error && error.message.startsWith("Forbidden")) return errorResponse(403, "Forbidden.");
  if (error instanceof Error && error.message.startsWith("Idempotency-Key")) return errorResponse(400, error.message);
  return errorResponse(500, "Internal server error.");
}

export function serializeTemplateVersion(version: {
  id: string;
  templateId: string;
  version: string;
  status: string;
  definition: unknown;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
}) {
  return {
    id: version.id,
    templateId: version.templateId,
    version: version.version,
    status: version.status,
    definition: version.definition,
    createdBy: version.createdBy,
    createdAt: version.createdAt.toISOString(),
    updatedAt: version.updatedAt.toISOString(),
    publishedAt: version.publishedAt?.toISOString() ?? null,
  };
}

export function serializeTemplate(template: {
  id: string;
  slug: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  versions: Parameters<typeof serializeTemplateVersion>[0][];
}) {
  return {
    id: template.id,
    slug: template.slug,
    createdBy: template.createdBy,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
    versions: template.versions.map(serializeTemplateVersion),
  };
}

export { jsonResponse };
