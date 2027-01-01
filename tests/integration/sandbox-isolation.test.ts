import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import { beginAuthorizedTenantContext, type OrganizationAction } from "../../src/server/auth/authorization";
import {
  createSandboxOperation,
  createSandboxRecord,
  getSandbox,
} from "../../src/server/sandboxes/sandbox-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run sandbox integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 2 });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 3 });
const suffix = randomUUID();
const organizationA = randomUUID();
const organizationB = randomUUID();
const projectA = randomUUID();
const projectB = randomUUID();
const ownerA = randomUUID();
const ownerB = randomUUID();
let sandboxA = "";

async function withAuthorizedTenant<T>(
  userId: string,
  organizationId: string,
  action: OrganizationAction,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await runtimePool.connect();
  try {
    await client.query("BEGIN");
    await beginAuthorizedTenantContext(client, userId, organizationId, action);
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

before(async () => {
  await adminPool.query(
    "INSERT INTO users(id,email) VALUES ($1,$2),($3,$4)",
    [ownerA, `sandbox-a-${suffix}@example.test`, ownerB, `sandbox-b-${suffix}@example.test`],
  );
  await adminPool.query(
    "INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'Sandbox A',$2,$3),($4,'Sandbox B',$5,$6)",
    [organizationA, `sandbox-a-${suffix}`, ownerA, organizationB, `sandbox-b-${suffix}`, ownerB],
  );
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id,user_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner')",
    [organizationA, ownerA, organizationB, ownerB],
  );
  await adminPool.query(
    "INSERT INTO projects(id,organization_id,created_by,name) VALUES ($1,$2,$3,'Project A'),($4,$5,$6,'Project B')",
    [projectA, organizationA, ownerA, projectB, organizationB, ownerB],
  );
});

after(async () => {
  await adminPool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [[organizationA, organizationB]]);
  await adminPool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[ownerA, ownerB]]);
  await adminPool.end();
  await runtimePool.end();
});

test("sandbox rows enforce authorization, tenant RLS, and scoped operation idempotency", async () => {
  await withAuthorizedTenant(ownerA, organizationA, "project:update", async (client) => {
    const sandbox = await createSandboxRecord(client, {
      organizationId: organizationA,
      projectId: projectA,
      actorUserId: ownerA,
      profile: "standard",
      provider: "docker",
      imageRef: "forge-sandbox:integration",
      resourceLimits: {
        cpuCores: 1,
        memoryMiB: 512,
        maxProcesses: 64,
        executionTimeoutSeconds: 30,
        maxOutputBytes: 32_768,
      },
      ttlSeconds: 600,
    });
    sandboxA = sandbox.id;
    const request = {
      sandboxId: sandbox.id,
      organizationId: organizationA,
      actorUserId: ownerA,
      kind: "create" as const,
      idempotencyKey: `create-${suffix}`,
      requestHash: "a".repeat(64),
    };
    const created = await createSandboxOperation(client, request);
    const replay = await createSandboxOperation(client, request);
    assert.equal(created.created, true);
    assert.equal(replay.created, false);
    assert.equal(replay.operation.id, created.operation.id);
    await assert.rejects(
      () => createSandboxOperation(client, { ...request, requestHash: "b".repeat(64) }),
      /Idempotency key was already used/,
    );
  });

  await withAuthorizedTenant(ownerB, organizationB, "project:read", async (client) => {
    assert.equal(await getSandbox(client, {
      organizationId: organizationB,
      projectId: projectB,
      sandboxId: sandboxA,
    }), null);
    await assert.rejects(
      () => createSandboxRecord(client, {
        organizationId: organizationB,
        projectId: projectA,
        actorUserId: ownerB,
        profile: "standard",
        provider: "docker",
        imageRef: "forge-sandbox:integration",
        resourceLimits: {
          cpuCores: 1,
          memoryMiB: 512,
          maxProcesses: 64,
          executionTimeoutSeconds: 30,
          maxOutputBytes: 32_768,
        },
        ttlSeconds: 600,
      }),
      /foreign key/i,
    );
  });

  await assert.rejects(
    () => withAuthorizedTenant(ownerB, organizationA, "project:read", async () => undefined),
    /Forbidden/,
  );
});
