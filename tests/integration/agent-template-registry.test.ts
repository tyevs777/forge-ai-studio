import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import { beginAuthorizedTenantContext, type OrganizationAction } from "../../src/server/auth/authorization";
import {
  createAgentTemplate,
  getAgentTemplate,
  getAgentTemplateByIdempotency,
  listAgentTemplates,
} from "../../src/server/agent-templates/template-store";
import type { AgentTemplateDefinition } from "../../src/server/agent-templates/template-schema";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run agent-template integration tests.");
}
const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 2 });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 3 });
const suffix = randomUUID();
const organizationA = randomUUID();
const organizationB = randomUUID();
const ownerA = randomUUID();
const ownerB = randomUUID();
let templateA = "";

const definition = (slug: string): AgentTemplateDefinition => ({
  apiVersion: "forge.ai/v1",
  kind: "AgentTemplate",
  metadata: {
    slug,
    name: "Integration template",
    version: "1.0.0",
    description: "",
    category: "base-development",
    visibility: "organization",
  },
  image: { repository: "registry.example.test/forge/template", digest: `sha256:${"c".repeat(64)}` },
  runtime: { preferred: "docker", compatibleWith: ["docker"] },
  agent: {
    enabled: false,
    workspace: { path: "/workspace", persistent: true },
    user: { name: "forge", uid: 1000, gid: 1000 },
  },
  resources: { cpuCores: 1, memoryMiB: 512, executionTimeoutSeconds: 60 },
  security: { privileged: false, rootFilesystemReadOnly: true, network: "restricted" },
  initialization: { executable: "forge-agent-init" },
});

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

async function assertQueryRejects(
  client: PoolClient,
  operation: () => Promise<unknown>,
  pattern: RegExp,
): Promise<void> {
  await client.query("SAVEPOINT expected_query_failure");
  try {
    await assert.rejects(operation, pattern);
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT expected_query_failure");
    await client.query("RELEASE SAVEPOINT expected_query_failure");
  }
}

before(async () => {
  await adminPool.query(
    "INSERT INTO users(id,email) VALUES ($1,$2),($3,$4)",
    [ownerA, `template-a-${suffix}@example.test`, ownerB, `template-b-${suffix}@example.test`],
  );
  await adminPool.query(
    "INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'Template A',$2,$3),($4,'Template B',$5,$6)",
    [organizationA, `template-a-${suffix}`, ownerA, organizationB, `template-b-${suffix}`, ownerB],
  );
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id,user_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner')",
    [organizationA, ownerA, organizationB, ownerB],
  );
});

after(async () => {
  await adminPool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [[organizationA, organizationB]]);
  await adminPool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[ownerA, ownerB]]);
  await adminPool.end();
  await runtimePool.end();
});

test("registry versions enforce tenant RLS, immutable version constraints, and idempotency keys", async () => {
  await withAuthorizedTenant(ownerA, organizationA, "agent:manage", async (client) => {
    const created = await createAgentTemplate(client, {
      organizationId: organizationA,
      actorUserId: ownerA,
      idempotencyKey: `template-${suffix}`,
      requestHash: "d".repeat(64),
      definition: definition(`template-${suffix}`),
    });
    templateA = created.id;
    assert.equal(created.versions.length, 1);
    assert.equal(created.versions[0].status, "draft");
    const replay = await getAgentTemplateByIdempotency(client, {
      organizationId: organizationA,
      actorUserId: ownerA,
      idempotencyKey: `template-${suffix}`,
    });
    assert.equal(replay?.template.id, created.id);
    assert.equal(replay?.requestHash, "d".repeat(64));
    await assertQueryRejects(client,
      () => client.query(
        "INSERT INTO agent_templates(organization_id,slug,created_by,idempotency_key,request_hash) VALUES ($1,$2,$3,$4,$5)",
        [organizationA, `different-${suffix}`, ownerA, `template-${suffix}`, "e".repeat(64)],
      ),
      /duplicate key/i,
    );
    await assertQueryRejects(client,
      () => client.query(
        "UPDATE agent_template_versions SET definition = definition || '{\"changed\":true}' WHERE template_id = $1",
        [created.id],
      ),
      /immutable/i,
    );
    await assertQueryRejects(client,
      () => client.query(
        "INSERT INTO agent_template_versions(organization_id,template_id,version,definition,image_repository,image_digest,runtime_compatibility,created_by,idempotency_key,request_hash) SELECT organization_id,template_id,version,definition,image_repository,image_digest,runtime_compatibility,created_by,$2,request_hash FROM agent_template_versions WHERE template_id = $1",
        [created.id, `duplicate-${suffix}`],
      ),
      /duplicate key/i,
    );
  });

  await withAuthorizedTenant(ownerB, organizationB, "agent:read", async (client) => {
    assert.equal(await getAgentTemplate(client, { organizationId: organizationB, templateId: templateA }), null);
    assert.equal((await listAgentTemplates(client, { organizationId: organizationB })).length, 0);
    await assert.rejects(
      () => createAgentTemplate(client, {
        organizationId: organizationA,
        actorUserId: ownerB,
        idempotencyKey: `cross-${suffix}`,
        requestHash: "f".repeat(64),
        definition: definition(`cross-${suffix}`),
      }),
      /row-level security|permission denied/i,
    );
  });
});
