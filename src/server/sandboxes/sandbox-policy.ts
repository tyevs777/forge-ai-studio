import type { ResourceLimits, SandboxProfile } from "./sandbox-schema";

export type SandboxProviderName = "docker" | "kata" | "gvisor" | "wasmtime" | "firecracker";

export type SandboxPolicy = {
  profile: SandboxProfile;
  provider: SandboxProviderName;
  imageRef: string;
  limits: ResourceLimits;
  ttlSeconds: number;
};

export class SandboxProfileUnavailableError extends Error {
  constructor(profile: SandboxProfile) {
    super(`The ${profile} sandbox profile is not available on this deployment.`);
    this.name = "SandboxProfileUnavailableError";
  }
}

export class SandboxConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxConfigurationError";
  }
}

const standardLimits: ResourceLimits = {
  cpuCores: 1,
  memoryMiB: 512,
  maxProcesses: 64,
  executionTimeoutSeconds: 30,
  maxOutputBytes: 32_768,
};

export function getSandboxPolicy(profile: SandboxProfile): SandboxPolicy {
  if (profile !== "standard") throw new SandboxProfileUnavailableError(profile);

  const imageRef = process.env.SANDBOX_DOCKER_IMAGE;
  const imagePattern = /^(?:[a-z0-9.-]+(?::[0-9]{1,5})?\/)?[a-z0-9._/-]+(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;
  if (!imageRef || imageRef.length > 512 || !imagePattern.test(imageRef) || /(^|:)latest(?:@|$)/i.test(imageRef)) {
    throw new SandboxConfigurationError("SANDBOX_DOCKER_IMAGE must name a valid, configured, non-latest sandbox image.");
  }

  return {
    profile,
    provider: "docker",
    imageRef,
    limits: { ...standardLimits },
    ttlSeconds: 3_600,
  };
}
