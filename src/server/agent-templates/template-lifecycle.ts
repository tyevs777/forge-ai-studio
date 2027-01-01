import { z } from "zod";
import { templateStatusSchema } from "./template-schema";

export type AgentTemplateStatus = z.infer<typeof templateStatusSchema>;

const transitions: Record<AgentTemplateStatus, readonly AgentTemplateStatus[]> = {
  draft: ["validating", "disabled"],
  validating: ["draft", "building", "failed", "disabled"],
  building: ["published", "failed", "disabled"],
  published: ["deprecated", "disabled"],
  deprecated: ["disabled"],
  disabled: [],
  failed: ["draft", "validating", "disabled"],
};

export class InvalidTemplateTransitionError extends Error {
  constructor(from: AgentTemplateStatus, to: AgentTemplateStatus) {
    super(`Agent template version cannot transition from ${from} to ${to}.`);
    this.name = "InvalidTemplateTransitionError";
  }
}

export function assertTemplateTransition(from: unknown, to: unknown): asserts to is AgentTemplateStatus {
  const current = templateStatusSchema.parse(from);
  const next = templateStatusSchema.parse(to);
  if (!transitions[current].includes(next)) throw new InvalidTemplateTransitionError(current, next);
}

export function transitionTemplateStatus(from: unknown, to: unknown): AgentTemplateStatus {
  assertTemplateTransition(from, to);
  return to;
}

export function isTemplateCompatibleWithRuntime(
  definition: { runtime: { preferred: string; compatibleWith: readonly string[] } },
  runtime: string,
): boolean {
  return definition.runtime.compatibleWith.includes(runtime);
}

/** OCI template execution is deliberately not available through Wasmtime. */
export function assertTemplateRuntimeSupported(definition: {
  runtime: { preferred: string; compatibleWith: readonly string[] };
}, runtime: string): void {
  if (!isTemplateCompatibleWithRuntime(definition, runtime)) {
    throw new Error("Agent template does not declare compatibility with the requested runtime.");
  }
  if (runtime !== "docker") {
    throw new Error("Only Docker provisioning is available for agent templates in this release.");
  }
}

export function assertTemplateMayBePublished(input: {
  status: AgentTemplateStatus;
  imageDigest: string | null;
  runtimeCompatibility: readonly string[];
}): void {
  if (input.status !== "building") throw new Error("Only a building template version may be published.");
  if (!input.imageDigest || !/^sha256:[a-f0-9]{64}$/.test(input.imageDigest)) {
    throw new Error("A published template version requires an immutable sha256 image digest.");
  }
  if (
    input.runtimeCompatibility.length === 0 ||
    input.runtimeCompatibility.some((runtime) => runtime !== "docker" && runtime !== "kata" && runtime !== "gvisor")
  ) {
    throw new Error("A published template version requires a supported runtime.");
  }
}
