import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import {
  assertMembershipAuthorizes,
  type OrganizationAction,
  type OrganizationRole,
} from "../../src/server/auth/authorization";
import {
  createAgentDefinition,
  deleteAgentDefinition,
  getAgentDefinition,
  listAgentDefinitions,
  updateAgentDefinition,
} from "../../src/server/agents/agent-store";
import type { AgentToolId } from "../../src/server/agents/agent-rules";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-agents-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-agents-runtime" });

const suffix = randomUUID();
const ownerId = randomUUID();
const memberId = randomUUID();
const otherOwnerId = randomUUID();
const orgId = randomUUID();
const otherOrgId = randomUUID();

const userIds = [ownerId, memberId, otherOwnerId];
const organizationIds = [orgId, otherOrgId];

async function withAuthorizedTenantContext<T>(
  userId: string,
  organizationId: string,
  action: OrganizationAction,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await runtimePool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_user_id',$1,true)", [userId]);
    const result = await client.query<{ organization_id: string; user_id: string; role: OrganizationRole }>(
      "SELECT organization_id, user_id, role FROM organization_memberships WHERE user_id = $1 AND organization_id = $2 AND status = 'active' LIMIT 1",
      [userId, organizationId],
    );
    const row = result.rows[0];
    const membership = row ? { organizationId: row.organization_id, userId: row.user_id, role: row.role } : null;
    assertMembershipAuthorizes(membership, { organizationId, userId }, action);
    await client.query("SELECT set_config('app.current_organization_id',$1,true)", [organizationId]);
    const value = await operation(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

before(async () => {
  await adminPool.query(
    `INSERT INTO users(id, email, status) VALUES
      ($1, $2, 'active'),
      ($3, $4, 'active'),
      ($5, $6, 'active')`,
    [
      ownerId,
      `agents-owner-${suffix}@example.test`,
      memberId,
      `agents-member-${suffix}@example.test`,
      otherOwnerId,
      `agents-other-${suffix}@example.test`,
    ],
  );
  await adminPool.query(
    `INSERT INTO organizations(id, name, slug, created_by) VALUES
      ($1, 'Agents Org', $2, $3),
      ($4, 'Agents Other Org', $5, $6)`,
    [orgId, `agents-org-${suffix}`, ownerId, otherOrgId, `agents-other-${suffix}`, otherOwnerId],
  );
  await adminPool.query(
    `INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES
      ($1, $2, 'owner', 'active'),
      ($1, $3, 'member', 'active'),
      ($4, $5, 'owner', 'active')`,
    [orgId, ownerId, memberId, otherOrgId, otherOwnerId],
  );
});

after(async () => {
  await adminPool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [organizationIds]);
  await adminPool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  await adminPool.end();
  await runtimePool.end();
});

test("agent definitions CRUD inside authorized tenant transactions", async () => {
  const created = await withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
    createAgentDefinition(client, {
      organizationId: orgId,
      createdBy: ownerId,
      name: "Docs Agent",
      description: "Reviews documentation.",
      systemPrompt: "You review project documentation.",
      status: "draft",
      toolAllowlist: ["project_file.read", "ai.chat"],
      model: "gpt-5o",
    }),
  );
  assert.equal(created.name, "Docs Agent");
  assert.equal(created.organizationId, orgId);
  assert.equal(created.status, "draft");
  assert.deepEqual(created.toolAllowlist, ["project_file.read", "ai.chat"]);

  const listed = await withAuthorizedTenantContext(ownerId, orgId, "agent:read", (client) =>
    listAgentDefinitions(client, { organizationId: orgId }),
  );
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, created.id);

  const updated = await withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
    updateAgentDefinition(client, {
      organizationId: orgId,
      agentId: created.id,
      status: "active",
      toolAllowlist: ["ai.chat"],
      model: null,
    }),
  );
  assert.equal(updated?.status, "active");
  assert.deepEqual(updated?.toolAllowlist, ["ai.chat"]);
  assert.equal(updated?.model, null);

  const fetched = await withAuthorizedTenantContext(memberId, orgId, "agent:read", (client) =>
    getAgentDefinition(client, { organizationId: orgId, agentId: created.id }),
  );
  assert.equal(fetched?.name, "Docs Agent");

  const deleted = await withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
    deleteAgentDefinition(client, { organizationId: orgId, agentId: created.id }),
  );
  assert.equal(deleted, true);
  const gone = await withAuthorizedTenantContext(ownerId, orgId, "agent:read", (client) =>
    getAgentDefinition(client, { organizationId: orgId, agentId: created.id }),
  );
  assert.equal(gone, null);
});

test("duplicate agent names inside one organization are rejected, names can repeat across tenants", async () => {
  const base = {
    createdBy: ownerId,
    name: "Shared Name",
    description: "",
    systemPrompt: "You help with project work.",
    status: "draft" as const,
    toolAllowlist: [] as AgentToolId[],
    model: null,
  };
  await withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
    createAgentDefinition(client, { organizationId: orgId, ...base }),
  );
  await assert.rejects(
    withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
      createAgentDefinition(client, { organizationId: orgId, ...base }),
    ),
    /already exists/,
  );
  const otherTenant = await withAuthorizedTenantContext(otherOwnerId, otherOrgId, "agent:manage", (client) =>
    createAgentDefinition(client, { organizationId: otherOrgId, ...base, createdBy: otherOwnerId }),
  );
  assert.equal(otherTenant.name, "Shared Name");
});

test("agent management requires a role that may manage agents", async () => {
  await assert.rejects(
    withAuthorizedTenantContext(memberId, orgId, "agent:manage", (client) =>
      createAgentDefinition(client, {
        organizationId: orgId,
        createdBy: memberId,
        name: "Member Agent",
        description: "",
        systemPrompt: "You should not be created.",
        status: "draft",
        toolAllowlist: [],
        model: null,
      }),
    ),
    /Forbidden/,
  );
});

test("RLS keeps agent definitions tenant-scoped and deny-by-default", async () => {
  const denyByDefault = await runtimePool.query("SELECT count(*)::int AS total FROM agent_definitions");
  assert.equal(denyByDefault.rows[0].total, 0);

  const created = await withAuthorizedTenantContext(ownerId, orgId, "agent:manage", (client) =>
    createAgentDefinition(client, {
      organizationId: orgId,
      createdBy: ownerId,
      name: "Isolated Agent",
      description: "",
      systemPrompt: "You stay inside your tenant.",
      status: "draft",
      toolAllowlist: [],
      model: null,
    }),
  );

  const crossTenantRead = await withAuthorizedTenantContext(otherOwnerId, otherOrgId, "agent:read", (client) =>
    getAgentDefinition(client, { organizationId: orgId, agentId: created.id }),
  );
  assert.equal(crossTenantRead, null);

  const crossTenantList = await withAuthorizedTenantContext(otherOwnerId, otherOrgId, "agent:read", (client) =>
    listAgentDefinitions(client, { organizationId: orgId }),
  );
  assert.deepEqual(crossTenantList, []);
});
