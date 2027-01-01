import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { writeAuditLog } from "../audit/audit-store";
import { withAuthorizedTenantTransaction } from "../auth/tenant-authorization";
import { enqueueWorkflowJob } from "../workflows/workflow-store";
import {
  assertSandboxTransition,
  InvalidSandboxTransitionError,
  transitionSandboxState,
} from "./sandbox-lifecycle";
import {
  getSandboxPolicy,
  SandboxConfigurationError,
  SandboxProfileUnavailableError,
} from "./sandbox-policy";
import {
  createSandboxOperation,
  createSandboxRecord,
  findSandboxOperationByIdempotency,
  getSandbox,
  getSandboxOperation,
  getSandboxForUpdate,
  listSandboxes,
  SandboxIdempotencyConflictError,
  SandboxNotFoundError,
  SandboxOperationStateError,
  SandboxStateConflictError,
  SandboxValidationError,
  updateSandboxState,
} from "./sandbox-store";
import {
  executeSandboxRequestSchema,
  sandboxProfileSchema,
  type SandboxOperationKind,
  type SandboxOperationRecord,
  type SandboxProfile,
  type SandboxRecord,
  type SandboxState,
} from "./sandbox-schema";
import { DockerSandboxProvider } from "./docker-sandbox-provider";
import { SandboxProviderError, type SandboxMetrics } from "./sandbox-provider";

type ActorContext = {
  organizationId: string;
  actorUserId: string;
  projectId: string;
};

function assertIdempotencyKey(value: string): void {
  if (value.length < 1 || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new SandboxValidationError("Idempotency-Key must contain 1 to 128 printable characters.");
  }
}

function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function idempotencyLockKey(input: ActorContext, key: string): string {
  return `${input.organizationId}:${input.actorUserId}:${key}`;
}

async function lockIdempotencyKey(client: PoolClient, input: ActorContext, key: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [idempotencyLockKey(input, key)]);
}

async function enqueueOperation(
  client: PoolClient,
  operation: SandboxOperationRecord,
): Promise<void> {
  await enqueueWorkflowJob(client, {
    kind: "sandbox.operation",
    payload: {
      operationId: operation.id,
      organizationId: operation.organizationId,
      actorUserId: operation.requestedBy,
    },
    maxAttempts: 5,
    idempotencyKey: `sandbox-operation:${operation.id}`,
  });
}

async function existingIdempotentOperation(
  client: PoolClient,
  input: ActorContext & { idempotencyKey: string; kind: SandboxOperationKind; requestHash: string },
): Promise<{ sandbox: SandboxRecord; operation: SandboxOperationRecord } | null> {
  const found = await findSandboxOperationByIdempotency(client, {
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    idempotencyKey: input.idempotencyKey,
  });
  if (!found) return null;
  if (found.operation.kind !== input.kind || found.requestHash !== input.requestHash) {
    throw new SandboxIdempotencyConflictError();
  }
  const sandbox = await getSandbox(client, {
    organizationId: input.organizationId,
    projectId: input.projectId,
    sandboxId: found.operation.sandboxId,
  });
  if (!sandbox) throw new SandboxNotFoundError();
  return { sandbox, operation: found.operation };
}

export async function createSandbox(input: ActorContext & {
  profile: SandboxProfile;
  idempotencyKey: string;
}): Promise<{ sandbox: SandboxRecord; operation: SandboxOperationRecord }> {
  assertIdempotencyKey(input.idempotencyKey);
  const profile = sandboxProfileSchema.parse(input.profile);
  const request = { kind: "create", projectId: input.projectId, profile };
  const requestHash = hashRequest(request);

  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "project:update", async (client) => {
    await lockIdempotencyKey(client, input, input.idempotencyKey);
    const existing = await existingIdempotentOperation(client, {
      ...input,
      kind: "create",
      requestHash,
    });
    if (existing) return existing;

    const policy = getSandboxPolicy(profile);
    const project = await client.query(
      "SELECT id FROM projects WHERE id = $1 AND organization_id = $2",
      [input.projectId, input.organizationId],
    );
    if (!project.rows[0]) throw new SandboxNotFoundError();

    const sandbox = await createSandboxRecord(client, {
      organizationId: input.organizationId,
      projectId: input.projectId,
      actorUserId: input.actorUserId,
      profile,
      provider: policy.provider,
      imageRef: policy.imageRef,
      resourceLimits: policy.limits,
      ttlSeconds: policy.ttlSeconds,
    });
    const { operation } = await createSandboxOperation(client, {
      sandboxId: sandbox.id,
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      kind: "create",
      idempotencyKey: input.idempotencyKey,
      requestHash,
    });
    await enqueueOperation(client, operation);
    await writeAuditLog(client, {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "sandbox.create_requested",
      resourceType: "sandbox",
      resourceId: sandbox.id,
      metadata: { profile },
    });
    return { sandbox, operation };
  });
}

const operationTransitions = {
  start: { from: new Set<SandboxState>(["stopped", "failed"]), to: "creating" as const },
  stop: { from: new Set<SandboxState>(["running"]), to: "stopping" as const },
  restart: { from: new Set<SandboxState>(["running"]), to: "stopping" as const },
  destroy: {
    from: new Set<SandboxState>(["pending", "creating", "running", "stopping", "stopped", "failed", "expired"]),
    to: "destroying" as const,
  },
} as const;

export async function requestSandboxOperation(input: ActorContext & {
  sandboxId: string;
  kind: "start" | "stop" | "restart" | "destroy" | "execute";
  idempotencyKey: string;
  command?: string;
  options?: { timeoutSeconds?: number; outputBytes?: number };
}): Promise<{ sandbox: SandboxRecord; operation: SandboxOperationRecord }> {
  assertIdempotencyKey(input.idempotencyKey);
  const executeInput = input.kind === "execute"
    ? executeSandboxRequestSchema.parse({ command: input.command, options: input.options })
    : undefined;
  const operationInput = executeInput ? {
    command: executeInput.command,
    options: {
      timeoutSeconds: executeInput.options?.timeoutSeconds ?? 30,
      outputBytes: executeInput.options?.outputBytes ?? 32_768,
    },
  } : {};
  const requestHash = hashRequest({ kind: input.kind, sandboxId: input.sandboxId, input: operationInput });

  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "project:update", async (client) => {
    await lockIdempotencyKey(client, input, input.idempotencyKey);
    const existing = await existingIdempotentOperation(client, {
      ...input,
      kind: input.kind,
      requestHash,
    });
    if (existing) return existing;

    const sandbox = await getSandboxForUpdate(client, {
      organizationId: input.organizationId,
      projectId: input.projectId,
      sandboxId: input.sandboxId,
    });
    if (!sandbox) throw new SandboxNotFoundError();

    if (input.kind === "execute") {
      if (sandbox.status !== "running") throw new SandboxOperationStateError("Commands can only run in a running sandbox.");
    } else {
      const transition = operationTransitions[input.kind];
      if (!transition.from.has(sandbox.status)) {
        throw new InvalidSandboxTransitionError(sandbox.status, transition.to);
      }
      assertSandboxTransition(sandbox.status, transition.to);
    }

    const { operation, created } = await createSandboxOperation(client, {
      sandboxId: sandbox.id,
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      input: operationInput,
    });

    let updatedSandbox = sandbox;
    if (created && input.kind !== "execute") {
      const target = operationTransitions[input.kind];
      updatedSandbox = await updateSandboxState(client, {
        organizationId: input.organizationId,
        sandboxId: sandbox.id,
        status: transitionSandboxState(sandbox.status, target.to),
        expectedStatus: sandbox.status,
        failureReason: null,
      });
    }
    if (created) await enqueueOperation(client, operation);
    if (created) {
      await writeAuditLog(client, {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: `sandbox.${input.kind}_requested`,
        resourceType: input.kind === "execute" ? "sandbox_operation" : "sandbox",
        resourceId: input.kind === "execute" ? operation.id : sandbox.id,
        metadata: { sandboxId: sandbox.id, operationId: operation.id },
      });
    }
    return { sandbox: updatedSandbox, operation };
  });
}

export async function listProjectSandboxes(input: ActorContext): Promise<SandboxRecord[]> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "project:read", (client) =>
    listSandboxes(client, { organizationId: input.organizationId, projectId: input.projectId }),
  );
}

export async function getProjectSandbox(input: ActorContext & { sandboxId: string }): Promise<SandboxRecord | null> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "project:read", (client) =>
    getSandbox(client, {
      organizationId: input.organizationId,
      projectId: input.projectId,
      sandboxId: input.sandboxId,
    }),
  );
}

export async function getProjectSandboxMetrics(
  input: ActorContext & { sandboxId: string },
): Promise<SandboxMetrics | null> {
  const sandbox = await getProjectSandbox(input);
  if (!sandbox) return null;
  if (sandbox.provider !== "docker") throw new SandboxProfileUnavailableError(sandbox.profile);
  try {
    return await new DockerSandboxProvider().getMetrics(sandbox.id);
  } catch (error) {
    if (error instanceof SandboxProviderError) throw error;
    throw new SandboxProviderError("Sandbox metrics are unavailable.", { cause: error });
  }
}

export async function getProjectSandboxOperation(
  input: ActorContext & { sandboxId: string; operationId: string },
): Promise<SandboxOperationRecord | null> {
  return withAuthorizedTenantTransaction(input.actorUserId, input.organizationId, "project:read", async (client) => {
    const operation = await getSandboxOperation(client, {
      organizationId: input.organizationId,
      sandboxId: input.sandboxId,
      operationId: input.operationId,
    });
    if (operation?.kind === "execute" && operation.requestedBy !== input.actorUserId) return null;
    return operation;
  });
}

export {
  SandboxConfigurationError,
  SandboxIdempotencyConflictError,
  SandboxNotFoundError,
  SandboxOperationStateError,
  SandboxStateConflictError,
  SandboxProfileUnavailableError,
  SandboxValidationError,
};
