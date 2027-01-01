import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  sandboxOperationKindSchema,
  sandboxProfileSchema,
  sandboxStateSchema,
  type ResourceLimits,
  type SandboxOperationKind,
  type SandboxOperationRecord,
  type SandboxProfile,
  type SandboxRecord,
  type SandboxState,
} from "./sandbox-schema";

type SandboxRow = {
  id: string;
  organization_id: string;
  project_id: string;
  created_by: string;
  profile: string;
  provider: string;
  image_ref: string;
  resource_limits: ResourceLimits;
  status: string;
  provider_sandbox_id: string | null;
  failure_reason: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
};

type OperationRow = {
  id: string;
  sandbox_id: string;
  organization_id: string;
  requested_by: string;
  kind: string;
  status: SandboxOperationRecord["status"];
  request_hash: string;
  input: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error_code: string | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
};

export class SandboxNotFoundError extends Error {
  constructor() {
    super("Sandbox not found.");
    this.name = "SandboxNotFoundError";
  }
}

export class SandboxIdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was already used for a different sandbox request.");
    this.name = "SandboxIdempotencyConflictError";
  }
}

export class SandboxValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxValidationError";
  }
}

export class SandboxOperationStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxOperationStateError";
  }
}

export class SandboxStateConflictError extends Error {
  constructor() {
    super("Sandbox state changed while the operation was being processed.");
    this.name = "SandboxStateConflictError";
  }
}

function mapSandbox(row: SandboxRow): SandboxRecord {
  const profile = sandboxProfileSchema.parse(row.profile);
  const status = sandboxStateSchema.parse(row.status);
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    createdBy: row.created_by,
    profile,
    provider: row.provider,
    imageRef: row.image_ref,
    resourceLimits: row.resource_limits,
    status,
    providerSandboxId: row.provider_sandbox_id,
    failureReason: row.failure_reason,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOperation(row: OperationRow): SandboxOperationRecord {
  return {
    id: row.id,
    sandboxId: row.sandbox_id,
    organizationId: row.organization_id,
    requestedBy: row.requested_by,
    kind: sandboxOperationKindSchema.parse(row.kind),
    status: row.status,
    input: row.input,
    result: row.result,
    errorCode: row.error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export async function getSandbox(
  client: PoolClient,
  input: { organizationId: string; projectId: string; sandboxId: string },
): Promise<SandboxRecord | null> {
  const result = await client.query<SandboxRow>(
    `SELECT * FROM sandboxes
     WHERE organization_id = $1 AND project_id = $2 AND id = $3`,
    [input.organizationId, input.projectId, input.sandboxId],
  );
  return result.rows[0] ? mapSandbox(result.rows[0]) : null;
}

export async function getSandboxForUpdate(
  client: PoolClient,
  input: { organizationId: string; projectId: string; sandboxId: string },
): Promise<SandboxRecord | null> {
  const result = await client.query<SandboxRow>(
    `SELECT * FROM sandboxes
     WHERE organization_id = $1 AND project_id = $2 AND id = $3
     FOR UPDATE`,
    [input.organizationId, input.projectId, input.sandboxId],
  );
  return result.rows[0] ? mapSandbox(result.rows[0]) : null;
}

export async function listSandboxes(
  client: PoolClient,
  input: { organizationId: string; projectId: string; limit?: number },
): Promise<SandboxRecord[]> {
  const result = await client.query<SandboxRow>(
    `SELECT * FROM sandboxes
     WHERE organization_id = $1 AND project_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [input.organizationId, input.projectId, input.limit ?? 50],
  );
  return result.rows.map(mapSandbox);
}

export async function createSandboxRecord(
  client: PoolClient,
  input: {
    organizationId: string;
    projectId: string;
    actorUserId: string;
    profile: SandboxProfile;
    provider: string;
    imageRef: string;
    resourceLimits: ResourceLimits;
    ttlSeconds: number;
  },
): Promise<SandboxRecord> {
  const result = await client.query<SandboxRow>(
    `INSERT INTO sandboxes(
       organization_id, project_id, created_by, profile, provider, image_ref, resource_limits, expires_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, now() + ($8 * interval '1 second'))
     RETURNING *`,
    [
      input.organizationId,
      input.projectId,
      input.actorUserId,
      input.profile,
      input.provider,
      input.imageRef,
      JSON.stringify(input.resourceLimits),
      input.ttlSeconds,
    ],
  );
  return mapSandbox(result.rows[0]);
}

export async function updateSandboxState(
  client: PoolClient,
  input: {
    organizationId: string;
    sandboxId: string;
    status: SandboxState;
    expectedStatus?: SandboxState;
    providerSandboxId?: string | null;
    failureReason?: string | null;
  },
): Promise<SandboxRecord> {
  const result = await client.query<SandboxRow>(
    `UPDATE sandboxes SET
       status = $3,
       provider_sandbox_id = COALESCE($4, provider_sandbox_id),
       failure_reason = $5,
       updated_at = now()
     WHERE organization_id = $1 AND id = $2
       AND ($6::text IS NULL OR status = $6)
     RETURNING *`,
    [
      input.organizationId,
      input.sandboxId,
      input.status,
      input.providerSandboxId ?? null,
      input.failureReason ?? null,
      input.expectedStatus ?? null,
    ],
  );
  if (!result.rows[0]) throw new SandboxStateConflictError();
  return mapSandbox(result.rows[0]);
}

export async function createSandboxOperation(
  client: PoolClient,
  input: {
    sandboxId: string;
    organizationId: string;
    actorUserId: string;
    kind: SandboxOperationKind;
    idempotencyKey: string;
    requestHash: string;
    input?: Record<string, unknown>;
  },
): Promise<{ operation: SandboxOperationRecord; created: boolean }> {
  const existing = await client.query<OperationRow>(
    `SELECT * FROM sandbox_operations
     WHERE organization_id = $1 AND requested_by = $2 AND idempotency_key = $3
     FOR UPDATE`,
    [input.organizationId, input.actorUserId, input.idempotencyKey],
  );
  if (existing.rows[0]) {
    const operation = mapOperation(existing.rows[0]);
    if (existing.rows[0].request_hash !== input.requestHash || existing.rows[0].kind !== input.kind) {
      throw new SandboxIdempotencyConflictError();
    }
    return { operation, created: false };
  }

  const operationId = randomUUID();
  const result = await client.query<OperationRow>(
    `INSERT INTO sandbox_operations(
       id, sandbox_id, organization_id, requested_by, kind, idempotency_key, request_hash, input
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING *`,
    [
      operationId,
      input.sandboxId,
      input.organizationId,
      input.actorUserId,
      input.kind,
      input.idempotencyKey,
      input.requestHash,
      JSON.stringify(input.input ?? {}),
    ],
  );
  return { operation: mapOperation(result.rows[0]), created: true };
}

export async function getSandboxOperation(
  client: PoolClient,
  input: { organizationId: string; sandboxId: string; operationId: string },
): Promise<SandboxOperationRecord | null> {
  const result = await client.query<OperationRow>(
    `SELECT * FROM sandbox_operations
     WHERE organization_id = $1 AND sandbox_id = $2 AND id = $3`,
    [input.organizationId, input.sandboxId, input.operationId],
  );
  return result.rows[0] ? mapOperation(result.rows[0]) : null;
}

export async function findSandboxOperationByIdempotency(
  client: PoolClient,
  input: { organizationId: string; actorUserId: string; idempotencyKey: string },
): Promise<{ operation: SandboxOperationRecord; requestHash: string } | null> {
  const result = await client.query<OperationRow>(
    `SELECT * FROM sandbox_operations
     WHERE organization_id = $1 AND requested_by = $2 AND idempotency_key = $3
     FOR UPDATE`,
    [input.organizationId, input.actorUserId, input.idempotencyKey],
  );
  const row = result.rows[0];
  return row ? { operation: mapOperation(row), requestHash: row.request_hash } : null;
}

export async function getSandboxForWorker(
  client: PoolClient,
  input: { organizationId: string; sandboxId: string },
): Promise<SandboxRecord | null> {
  const result = await client.query<SandboxRow>(
    "SELECT * FROM sandboxes WHERE organization_id = $1 AND id = $2 FOR UPDATE",
    [input.organizationId, input.sandboxId],
  );
  return result.rows[0] ? mapSandbox(result.rows[0]) : null;
}

export async function getOperationForWorker(
  client: PoolClient,
  input: { organizationId: string; operationId: string },
): Promise<SandboxOperationRecord | null> {
  const result = await client.query<OperationRow>(
    "SELECT * FROM sandbox_operations WHERE organization_id = $1 AND id = $2 FOR UPDATE",
    [input.organizationId, input.operationId],
  );
  return result.rows[0] ? mapOperation(result.rows[0]) : null;
}

export async function updateSandboxOperation(
  client: PoolClient,
  input: {
    organizationId: string;
    operationId: string;
    status: SandboxOperationRecord["status"];
    result?: Record<string, unknown> | null;
    errorCode?: string | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE sandbox_operations SET
       status = $3,
       result = $4::jsonb,
       error_code = $5,
       updated_at = now(),
       completed_at = CASE WHEN $3 IN ('succeeded', 'failed') THEN now() ELSE NULL END
     WHERE organization_id = $1 AND id = $2`,
    [
      input.organizationId,
      input.operationId,
      input.status,
      input.result === undefined || input.result === null ? null : JSON.stringify(input.result),
      input.errorCode ?? null,
    ],
  );
}
