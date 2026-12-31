import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import {
  addOrganizationMember,
  createOrganizationWithOwner,
  listOrganizationMembers,
  removeOrganizationMember,
  transferOrganizationOwnership,
  updateOrganizationMemberRole,
} from "../../src/server/organizations/membership-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-membership-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-membership-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];

async function createUser(label: string): Promise<string> {
  const id = randomUUID();
  await adminPool.query("INSERT INTO users(id, email, display_name) VALUES ($1, $2, $3)", [
    id,
    `${label}-${suffix}@example.test`,
    label,
  ]);
  userIds.push(id);
  return id;
}

async function createOrganization(
  ownerUserId: string,
  members: Array<{ userId: string; role: "owner" | "admin" | "member"; status?: "active" | "suspended" | "invited" }>,
): Promise<string> {
  const id = randomUUID();
  await adminPool.query("INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'Test Org', $2, $3)", [
    id,
    `test-org-${id.slice(0, 8)}`,
    ownerUserId,
  ]);
  for (const member of members) {
    await adminPool.query(
      "INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES ($1, $2, $3, $4)",
      [id, member.userId, member.role, member.status ?? "active"],
    );
  }
  organizationIds.push(id);
  return id;
}

async function withTenantContext<T>(
  organizationId: string,
  userId: string,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await runtimePool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.current_user_id',$1,true), set_config('app.current_organization_id',$2,true)",
      [userId, organizationId],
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

async function rolesFor(organizationId: string): Promise<Record<string, string>> {
  const result = await adminPool.query<{ user_id: string; role: string }>(
    "SELECT user_id, role FROM organization_memberships WHERE organization_id = $1",
    [organizationId],
  );
  return Object.fromEntries(result.rows.map((row) => [row.user_id, row.role]));
}

after(async () => {
  if (organizationIds.length > 0) {
    await adminPool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [organizationIds]);
  }
  if (userIds.length > 0) {
    await adminPool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  }
  await adminPool.end();
  await runtimePool.end();
});

test("DB trigger rejects removing or demoting the last active owner", async () => {
  const owner = await createUser("trigger-owner");
  const org = await createOrganization(owner, [{ userId: owner, role: "owner" }]);

  await assert.rejects(
    withTenantContext(org, owner, (client) =>
      client.query("UPDATE organization_memberships SET role = 'admin' WHERE organization_id = $1 AND user_id = $2", [
        org,
        owner,
      ]),
    ),
    /at least one active owner/i,
  );
  await assert.rejects(
    withTenantContext(org, owner, (client) =>
      client.query("DELETE FROM organization_memberships WHERE organization_id = $1 AND user_id = $2", [org, owner]),
    ),
    /at least one active owner/i,
  );
  assert.equal((await rolesFor(org))[owner], "owner");
});

test("membership store refuses to modify owners through manage-member operations", async () => {
  const owner = await createUser("store-owner");
  const admin = await createUser("store-admin");
  const org = await createOrganization(owner, [
    { userId: owner, role: "owner" },
    { userId: admin, role: "admin" },
  ]);

  await withTenantContext(org, admin, async (client) => {
    await assert.rejects(
      removeOrganizationMember(client, { organizationId: org, userId: owner }),
      /Cannot remove an organization owner/,
    );
    await assert.rejects(
      updateOrganizationMemberRole(client, { organizationId: org, userId: owner, role: "member" }),
      /Cannot change an owner's role/,
    );
  });
});

test("membership store adds, updates, lists and removes non-owner members", async () => {
  const owner = await createUser("manage-owner");
  const existing = await createUser("manage-existing");
  const newcomer = await createUser("manage-newcomer");
  const org = await createOrganization(owner, [
    { userId: owner, role: "owner" },
    { userId: existing, role: "member" },
  ]);

  await assert.rejects(
    withTenantContext(org, owner, (client) =>
      addOrganizationMember(client, { organizationId: org, userId: existing, role: "member" }),
    ),
    /already a member/,
  );

  await withTenantContext(org, owner, async (client) => {
    const added = await addOrganizationMember(client, { organizationId: org, userId: newcomer, role: "admin" });
    assert.equal(added.role, "admin");
    assert.equal(added.status, "active");
    assert.equal(added.userId, newcomer);

    await updateOrganizationMemberRole(client, { organizationId: org, userId: newcomer, role: "member" });
    const listed = await listOrganizationMembers(client, org);
    assert.equal(listed.find((member) => member.userId === newcomer)?.role, "member");

    await removeOrganizationMember(client, { organizationId: org, userId: newcomer });
    const afterRemoval = await listOrganizationMembers(client, org);
    assert.equal(afterRemoval.some((member) => member.userId === newcomer), false);

    await assert.rejects(
      addOrganizationMember(client, { organizationId: org, userId: randomUUID(), role: "member" }),
      /User does not exist/,
    );
  });
});

test("ownership transfer atomically promotes an active member and demotes the previous owner", async () => {
  const owner = await createUser("transfer-owner");
  const target = await createUser("transfer-target");
  const suspended = await createUser("transfer-suspended");
  const org = await createOrganization(owner, [
    { userId: owner, role: "owner" },
    { userId: target, role: "member" },
    { userId: suspended, role: "member", status: "suspended" },
  ]);

  await assert.rejects(
    withTenantContext(org, owner, (client) =>
      transferOrganizationOwnership(client, { organizationId: org, actorUserId: owner, targetUserId: suspended }),
    ),
    /active organization member/,
  );

  const result = await withTenantContext(org, owner, (client) =>
    transferOrganizationOwnership(client, { organizationId: org, actorUserId: owner, targetUserId: target }),
  );
  assert.deepEqual(result, { previousOwnerId: owner, newOwnerId: target });
  assert.deepEqual(await rolesFor(org), { [owner]: "admin", [target]: "owner", [suspended]: "member" });

  await assert.rejects(
    withTenantContext(org, target, (client) =>
      transferOrganizationOwnership(client, { organizationId: org, actorUserId: owner, targetUserId: suspended }),
    ),
    /Forbidden: organization ownership required/,
  );
});

test("concurrent ownership transfers serialize so only one target becomes owner", async () => {
  const owner = await createUser("race-owner");
  const targetA = await createUser("race-target-a");
  const targetB = await createUser("race-target-b");
  const org = await createOrganization(owner, [
    { userId: owner, role: "owner" },
    { userId: targetA, role: "member" },
    { userId: targetB, role: "member" },
  ]);

  const results = await Promise.allSettled([
    withTenantContext(org, owner, (client) =>
      transferOrganizationOwnership(client, { organizationId: org, actorUserId: owner, targetUserId: targetA }),
    ),
    withTenantContext(org, owner, (client) =>
      transferOrganizationOwnership(client, { organizationId: org, actorUserId: owner, targetUserId: targetB }),
    ),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);

  const roles = await rolesFor(org);
  assert.equal(roles[owner], "admin");
  const owners = Object.values(roles).filter((role) => role === "owner");
  assert.equal(owners.length, 1);
  assert.ok(roles[targetA] === "owner" || roles[targetB] === "owner");
});

test("organization creation creates the first owner and cascade delete succeeds", async () => {
  const owner = await createUser("create-owner");
  const org = randomUUID();
  organizationIds.push(org);

  const created = await withTenantContext(org, owner, (client) =>
    createOrganizationWithOwner(client, {
      organizationId: org,
      ownerUserId: owner,
      name: "Created Org",
      slug: `created-org-${org.slice(0, 8)}`,
    }),
  );
  assert.equal(created.id, org);
  assert.deepEqual(await rolesFor(org), { [owner]: "owner" });

  await adminPool.query("DELETE FROM organizations WHERE id = $1", [org]);
  const remaining = await adminPool.query("SELECT 1 FROM organization_memberships WHERE organization_id = $1", [org]);
  assert.equal(remaining.rowCount, 0);
});
