import type { Pool, PoolClient } from "pg";
import { beginAuthorizedTenantContext } from "../auth/authorization";
import { DockerSandboxProvider } from "./docker-sandbox-provider";
import {
  getOperationForWorker,
  getSandboxForWorker,
  SandboxNotFoundError,
  SandboxStateConflictError,
  updateSandboxOperation,
  updateSandboxState,
} from "./sandbox-store";
import { SandboxProviderError } from "./sandbox-provider";
import { assertSandboxTransition, transitionSandboxState } from "./sandbox-lifecycle";
import { executeOptionsSchema, type SandboxOperationKind, type SandboxRecord } from "./sandbox-schema";
import type { WorkflowJob } from "../workflows/workflow-store";

type OperationContext = {
  organizationId: string;
  actorUserId: string;
  operationId: string;
};

async function withTenantContext<T>(
  pool: Pool,
  input: { organizationId: string; actorUserId: string },
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.current_user_id',$1,true), set_config('app.current_organization_id',$2,true)",
      [input.actorUserId, input.organizationId],
    );
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function withAuthorizedTenantContext<T>(
  pool: Pool,
  input: { organizationId: string; actorUserId: string },
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await beginAuthorizedTenantContext(client, input.actorUserId, input.organizationId, "project:update");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function operationContext(job: WorkflowJob): OperationContext {
  const { operationId, organizationId, actorUserId } = job.payload;
  if (
    typeof operationId !== "string" ||
    typeof organizationId !== "string" ||
    typeof actorUserId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(operationId) ||
    !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(organizationId) ||
    !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(actorUserId)
  ) {
    throw new Error("Sandbox operation job payload is invalid.");
  }
  return { operationId, organizationId, actorUserId };
}

function providerOperation(kind: SandboxOperationKind): kind is Exclude<SandboxOperationKind, "create" | "execute"> {
  return kind === "start" || kind === "stop" || kind === "restart" || kind === "destroy";
}

async function markFailed(
  pool: Pool,
  context: OperationContext,
  sandboxId: string,
  kind: SandboxOperationKind,
): Promise<void> {
  await withTenantContext(pool, context, async (client) => {
    const sandbox = await getSandboxForWorker(client, {
      organizationId: context.organizationId,
      sandboxId,
    });
    if (sandbox && kind !== "execute" && sandbox.status !== "destroyed") {
      await updateSandboxState(client, {
        organizationId: context.organizationId,
        sandboxId,
        status: transitionSandboxState(sandbox.status, "failed"),
        expectedStatus: sandbox.status,
        failureReason: "Sandbox operation failed.",
      });
    }
    await updateSandboxOperation(client, {
      organizationId: context.organizationId,
      operationId: context.operationId,
      status: "failed",
      errorCode: "provider_error",
    });
  });
}

async function setSandboxState(
  pool: Pool,
  context: OperationContext,
  sandboxId: string,
  sandbox: SandboxRecord,
  target: SandboxRecord["status"],
  providerSandboxId?: string,
): Promise<SandboxRecord> {
  assertSandboxTransition(sandbox.status, target);
  return withTenantContext(pool, context, (client) =>
    updateSandboxState(client, {
      organizationId: context.organizationId,
      sandboxId,
      status: transitionSandboxState(sandbox.status, target),
      expectedStatus: sandbox.status,
      providerSandboxId,
      failureReason: null,
    }),
  );
}

export async function processSandboxOperation(
  pool: Pool,
  job: WorkflowJob,
  signal: AbortSignal,
): Promise<void> {
  if (job.kind !== "sandbox.operation") throw new Error("Unsupported sandbox job kind.");
  const context = operationContext(job);

  const prepareOperation = () => withAuthorizedTenantContext(pool, context, async (client) => {
    const operation = await getOperationForWorker(client, {
      organizationId: context.organizationId,
      operationId: context.operationId,
    });
    if (!operation || operation.requestedBy !== context.actorUserId) throw new SandboxNotFoundError();
    if (operation.status === "succeeded" || operation.status === "failed") return null;
    const sandbox = await getSandboxForWorker(client, {
      organizationId: context.organizationId,
      sandboxId: operation.sandboxId,
    });
    if (!sandbox) throw new SandboxNotFoundError();
    const completedState = operation.kind === "create" || operation.kind === "start" || operation.kind === "restart"
      ? "running"
      : operation.kind === "stop"
        ? "stopped"
        : operation.kind === "destroy"
          ? "destroyed"
          : null;
    if (completedState && sandbox.status === completedState) {
      await updateSandboxOperation(client, {
        organizationId: context.organizationId,
        operationId: operation.id,
        status: "succeeded",
        result: {},
      });
      return null;
    }
    if (operation.status === "running" && operation.kind === "execute") {
      await updateSandboxOperation(client, {
        organizationId: context.organizationId,
        operationId: operation.id,
        status: "failed",
        errorCode: "execution_outcome_unknown",
      });
      return null;
    }
    const expectedStates: Record<SandboxOperationKind, ReadonlySet<SandboxRecord["status"]>> = {
      create: new Set(["pending", "creating"]),
      start: new Set(["creating"]),
      stop: new Set(["stopping"]),
      restart: new Set(["stopping"]),
      destroy: new Set(["destroying"]),
      execute: new Set(["running"]),
    };
    if (!expectedStates[operation.kind].has(sandbox.status)) {
      await updateSandboxOperation(client, {
        organizationId: context.organizationId,
        operationId: operation.id,
        status: "failed",
        errorCode: "state_conflict",
      });
      return null;
    }
    await updateSandboxOperation(client, {
      organizationId: context.organizationId,
      operationId: operation.id,
      status: "running",
    });
    let activeSandbox = sandbox;
    if (operation.kind === "create" && sandbox.status === "pending") {
      activeSandbox = await updateSandboxState(client, {
        organizationId: context.organizationId,
        sandboxId: sandbox.id,
        status: transitionSandboxState(sandbox.status, "creating"),
        expectedStatus: sandbox.status,
      });
    }
    return { operation, sandbox: activeSandbox };
  });
  let prepared: Awaited<ReturnType<typeof prepareOperation>>;
  try {
    prepared = await prepareOperation();
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith("Forbidden")) throw error;
    await failRevokedOperation(pool, context);
    return;
  }
  if (!prepared) return;
  if (signal.aborted) throw new Error("Sandbox worker lost its workflow lease.");

  const { operation, sandbox } = prepared;
  const provider = new DockerSandboxProvider();
  try {
    if (operation.kind === "create") {
      if (sandbox.provider !== "docker" || sandbox.status !== "creating") {
        throw new Error("Sandbox provider or state is unsupported.");
      }

      await provider.create(
        { sandboxId: sandbox.id, imageRef: sandbox.imageRef, limits: sandbox.resourceLimits },
        signal,
      );
      await provider.start(sandbox.id, signal);
      await setSandboxState(pool, context, sandbox.id, sandbox, "running", sandbox.id);
    } else if (operation.kind === "execute") {
      if (sandbox.provider !== "docker" || sandbox.status !== "running") {
        throw new Error("Sandbox provider or state is unsupported.");
      }
      const command = operation.input.command;
      const options = executeOptionsSchema.safeParse(operation.input.options);
      if (typeof command !== "string" || !options.success) throw new Error("Sandbox execution input is invalid.");
      const result = await provider.execute(sandbox.id, command, {
        timeoutSeconds: Math.min(options.data.timeoutSeconds ?? sandbox.resourceLimits.executionTimeoutSeconds, 300),
        outputBytes: Math.min(options.data.outputBytes ?? sandbox.resourceLimits.maxOutputBytes, 65_536),
        signal,
      });
      if (result.exitCode < 0) throw new Error("Sandbox command failed or exceeded its limits.");
      await withTenantContext(pool, context, (client) =>
        updateSandboxOperation(client, {
          organizationId: context.organizationId,
          operationId: operation.id,
          status: "succeeded",
          result,
        }),
      );
      return;
    } else if (providerOperation(operation.kind)) {
      if (sandbox.provider !== "docker") throw new Error("Sandbox provider is unsupported.");
      switch (operation.kind) {
        case "start":
          await provider.create(
            { sandboxId: sandbox.id, imageRef: sandbox.imageRef, limits: sandbox.resourceLimits },
            signal,
          );
          await provider.start(sandbox.id, signal);
          await setSandboxState(pool, context, sandbox.id, sandbox, "running", sandbox.id);
          break;
        case "stop":
          await provider.stop(sandbox.id, signal);
          await setSandboxState(pool, context, sandbox.id, sandbox, "stopped");
          break;
        case "restart":
          await provider.restart(sandbox.id, signal);
          await setSandboxState(pool, context, sandbox.id, sandbox, "running", sandbox.id);
          break;
        case "destroy":
          await provider.destroy(sandbox.id, signal);
          await setSandboxState(pool, context, sandbox.id, sandbox, "destroyed");
          break;
      }
    } else {
      throw new Error("Sandbox operation is unsupported.");
    }
    await withTenantContext(pool, context, (client) =>
      updateSandboxOperation(client, {
        organizationId: context.organizationId,
        operationId: operation.id,
        status: "succeeded",
        result: {},
      }),
    );
  } catch (error) {
    if (error instanceof SandboxStateConflictError) throw error;
    const failureKind = error instanceof SandboxProviderError ? "provider" : "operation";
    console.error(`Sandbox operation ${operation.id} failed (${failureKind}).`);
    await markFailed(pool, context, sandbox.id, operation.kind);
  }
}

async function failRevokedOperation(pool: Pool, context: OperationContext): Promise<void> {
  await withTenantContext(pool, context, async (client) => {
    const operation = await getOperationForWorker(client, {
      organizationId: context.organizationId,
      operationId: context.operationId,
    });
    if (!operation || operation.requestedBy !== context.actorUserId ||
        operation.status === "succeeded" || operation.status === "failed") return;
    const sandbox = await getSandboxForWorker(client, {
      organizationId: context.organizationId,
      sandboxId: operation.sandboxId,
    });
    if (!sandbox) throw new SandboxNotFoundError();

    const completedState = operation.kind === "create" || operation.kind === "start" || operation.kind === "restart"
      ? "running"
      : operation.kind === "stop"
        ? "stopped"
        : operation.kind === "destroy"
          ? "destroyed"
          : null;
    if (completedState && sandbox.status === completedState) {
      await updateSandboxOperation(client, {
        organizationId: context.organizationId,
        operationId: operation.id,
        status: "succeeded",
        result: {},
      });
      return;
    }

    if (operation.kind !== "execute" && sandbox.status !== "failed" && sandbox.status !== "destroyed") {
      await updateSandboxState(client, {
        organizationId: context.organizationId,
        sandboxId: sandbox.id,
        status: transitionSandboxState(sandbox.status, "failed"),
        expectedStatus: sandbox.status,
        failureReason: "Sandbox operation authorization expired before execution.",
      });
    }
    await updateSandboxOperation(client, {
      organizationId: context.organizationId,
      operationId: operation.id,
      status: "failed",
      errorCode: "authorization_revoked",
    });
  });
}
