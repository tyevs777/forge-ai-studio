import { z } from "zod";

export const sandboxProfileSchema = z.enum(["standard", "isolated", "high-security", "wasm"]);
export type SandboxProfile = z.infer<typeof sandboxProfileSchema>;

export const sandboxStateSchema = z.enum([
  "pending",
  "creating",
  "running",
  "stopping",
  "stopped",
  "failed",
  "expired",
  "destroying",
  "destroyed",
]);
export type SandboxState = z.infer<typeof sandboxStateSchema>;

export const sandboxOperationKindSchema = z.enum(["create", "start", "stop", "restart", "destroy", "execute"]);
export type SandboxOperationKind = z.infer<typeof sandboxOperationKindSchema>;

export const executeOptionsSchema = z.object({
  timeoutSeconds: z.number().int().min(1).max(300).optional(),
  outputBytes: z.number().int().min(1_024).max(65_536).optional(),
});

export const executeSandboxRequestSchema = z.object({
  command: z.string().min(1).max(8_192),
  options: executeOptionsSchema.optional(),
});

export const sandboxIdSchema = z.uuid();

export type ResourceLimits = {
  cpuCores: number;
  memoryMiB: number;
  maxProcesses: number;
  executionTimeoutSeconds: number;
  maxOutputBytes: number;
};

export type SandboxRecord = {
  id: string;
  organizationId: string;
  projectId: string;
  createdBy: string;
  profile: SandboxProfile;
  provider: string;
  imageRef: string;
  resourceLimits: ResourceLimits;
  status: SandboxState;
  providerSandboxId: string | null;
  failureReason: string | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type SandboxOperationRecord = {
  id: string;
  sandboxId: string;
  organizationId: string;
  requestedBy: string;
  kind: SandboxOperationKind;
  status: "queued" | "running" | "succeeded" | "failed";
  input: Record<string, unknown>;
  result: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};
