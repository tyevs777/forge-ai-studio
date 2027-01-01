import { z } from "zod";

export const TEMPLATE_RUNTIME_TYPES = ["docker", "kata", "gvisor"] as const;
export const templateRuntimeSchema = z.enum(TEMPLATE_RUNTIME_TYPES);
export const templateStatusSchema = z.enum([
  "draft",
  "validating",
  "building",
  "published",
  "deprecated",
  "disabled",
  "failed",
]);

const slugSchema = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a lowercase, hyphen-separated slug.");
const semverSchema = z.string().regex(
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
  "Version must be a semantic version.",
);

const repositorySchema = z.string().min(1).max(255).regex(
  /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/,
  "Image repository must be a lowercase OCI repository without a tag or digest.",
);

export const agentTemplateDefinitionSchema = z.object({
  apiVersion: z.literal("forge.ai/v1"),
  kind: z.literal("AgentTemplate"),
  metadata: z.object({
    slug: slugSchema,
    name: z.string().trim().min(1).max(120),
    version: semverSchema,
    description: z.string().max(2000),
    category: slugSchema,
    visibility: z.literal("organization"),
  }).strict(),
  image: z.object({
    repository: repositorySchema,
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/, "Image digest must be an immutable sha256 digest."),
  }).strict(),
  runtime: z.object({
    preferred: templateRuntimeSchema,
    compatibleWith: z.array(templateRuntimeSchema).min(1).max(3),
  }).strict(),
  agent: z.object({
    enabled: z.boolean(),
    workspace: z.object({
      path: z.literal("/workspace"),
      persistent: z.literal(true),
    }).strict(),
    user: z.object({
      name: z.literal("forge"),
      uid: z.literal(1000),
      gid: z.literal(1000),
    }).strict(),
  }).strict(),
  resources: z.object({
    cpuCores: z.number().int().min(1).max(8),
    memoryMiB: z.number().int().min(128).max(8192),
    executionTimeoutSeconds: z.number().int().min(1).max(3600),
  }).strict(),
  security: z.object({
    privileged: z.literal(false),
    rootFilesystemReadOnly: z.literal(true),
    network: z.enum(["none", "restricted"]),
  }).strict(),
  initialization: z.object({
    executable: z.literal("forge-agent-init"),
  }).strict(),
}).strict().superRefine((definition, context) => {
  if (!definition.runtime.compatibleWith.includes(definition.runtime.preferred)) {
    context.addIssue({
      code: "custom",
      path: ["runtime", "preferred"],
      message: "Preferred runtime must be listed in compatibleWith.",
    });
  }
  if (new Set(definition.runtime.compatibleWith).size !== definition.runtime.compatibleWith.length) {
    context.addIssue({
      code: "custom",
      path: ["runtime", "compatibleWith"],
      message: "Runtime compatibility entries must be unique.",
    });
  }
});

export type AgentTemplateDefinition = z.infer<typeof agentTemplateDefinitionSchema>;

export const createAgentTemplateRequestSchema = z.object({
  definition: agentTemplateDefinitionSchema,
}).strict();

export function validateAgentTemplateDefinition(value: unknown): AgentTemplateDefinition {
  return agentTemplateDefinitionSchema.parse(value);
}
