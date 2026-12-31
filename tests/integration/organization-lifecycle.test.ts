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
  deleteOrganization,
  findActiveUserIdByEmail,
  getOrganization,
  listOrganizationsForUser,
  updateOrganization,
} from "../../src/server/organizations/membership-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-org-lifecycle-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-org-lifecycle-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];

const userB = randomUUID();
const orgA = randomUUID();
const orgB = randomUUID();

const activeUserId = randomUUID();
const disabledUserId = randomUUID();

async function withUserContext<T>(userId: string, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await runtimePool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_user_id',$1,true)", [userId]);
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
    `INSERT INTO users(id, email, display_name, status) VALUES
      ($1, $2, 'User A', 'active'),
      ($3, $4, 'Disabled User', 'disabled'),
      ($5, $6, 'User B', 'active')`,
    [
      activeUserId,
      `Lifecycle-A-${suffix}@Example.test`,
      disabledUserId,
      `lifecycle-disabled-${suffix}@example.test`,
      userB,
      `lifecycle-b-${suffix}@example.test`,
    ],
  );
  userIds.push(activeUserId, disabledUserId, userB);
  organizationIds.push(orgA, orgB);
  await adminPool.query(
    `INSERT INTO organizations(id, name, slug, created_by) VALUES
      ($1, 'Zeta Studio', $2, $3),
      ($4, 'Alpha Studio', $5, $3)`,
    [
      orgA,
      `zeta-studio-${suffix}`,
      activeUserId,
      orgB,
      `alpha-studio-${suffix}`,
    ],
  );
  await adminPool.query(
    `INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES
      ($1, $2, 'owner', 'active'),
      ($1, $3, 'member', 'suspended'),
      ($4, $2, 'admin', 'active'),
      ($4, $5, 'owner', 'active')`,
    [orgA, activeUserId, disabledUserId, orgB, userB],
  );
});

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

test("user-scoped listing returns only organizations with active membership", async () => {
  const forActive = await withUserContext(activeUserId, (client) => listOrganizationsForUser(client, activeUserId));
  assert.deepEqual(
    forActive.map((organization) => ({ id: organization.id, role: organization.role })),
    [
      { id: orgB, role: "admin" },
      { id: orgA, role: "owner" },
    ],
  );

  const forSuspended = await withUserContext(disabledUserId, (client) => listOrganizationsForUser(client, disabledUserId));
  assert.deepEqual(forSuspended, []);

  const forUserB = await withUserContext(userB, (client) => listOrganizationsForUser(client, userB));
  assert.deepEqual(
    forUserB.map((organization) => ({ id: organization.id, role: organization.role })),
    [{ id: orgB, role: "owner" }],
  );
});

test("organization store reads, updates and rejects duplicate slugs", async () => {
  const organization = await withAuthorizedTenantContext(activeUserId, orgA, "organization:read", (client) =>
    getOrganization(client, orgA),
  );
  assert.deepEqual(organization, { id: orgA, name: "Zeta Studio", slug: `zeta-studio-${suffix}` });

  const updated = await withAuthorizedTenantContext(activeUserId, orgA, "organization:update", (client) =>
    updateOrganization(client, { organizationId: orgA, name: "Zeta Renamed", slug: `zeta-renamed-${suffix}` }),
  );
  assert.deepEqual(updated, { id: orgA, name: "Zeta Renamed", slug: `zeta-renamed-${suffix}` });

  await assert.rejects(
    withAuthorizedTenantContext(activeUserId, orgA, "organization:update", (client) =>
      updateOrganization(client, { organizationId: orgA, name: "Zeta", slug: `alpha-studio-${suffix}` }),
    ),
    /Organization slug is already in use/,
  );

  const crossTenant = await withAuthorizedTenantContext(userB, orgA, "organization:read", (client) =>
    getOrganization(client, orgA),
  ).catch((error: unknown) => {
    assert.match(String(error), /Forbidden/);
    return null;
  });
  assert.equal(crossTenant, null);
});

test("email lookup finds only active users case-insensitively", async () => {
  await withUserContext(activeUserId, async (client) => {
    assert.equal(await findActiveUserIdByEmail(client, `  lifecycle-a-${suffix}@example.TEST  `), activeUserId);
    assert.equal(await findActiveUserIdByEmail(client, `lifecycle-disabled-${suffix}@example.test`), null);
    assert.equal(await findActiveUserIdByEmail(client, `missing-${suffix}@example.test`), null);
    assert.equal(await findActiveUserIdByEmail(client, "   "), null);
  });
});

test("organization delete cascades memberships and projects", async () => {
  const tempOrg = randomUUID();
  organizationIds.push(tempOrg);
  await adminPool.query("INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'Temp Org', $2, $3)", [
    tempOrg,
    `temp-org-${tempOrg.slice(0, 8)}`,
    activeUserId,
  ]);
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')",
    [tempOrg, activeUserId],
  );
  await adminPool.query("INSERT INTO projects(organization_id, created_by, name) VALUES ($1, $2, 'Temp Project')", [
    tempOrg,
    activeUserId,
  ]);

  const deleted = await withAuthorizedTenantContext(activeUserId, tempOrg, "organization:delete", (client) =>
    deleteOrganization(client, tempOrg),
  );
  assert.equal(deleted, true);

  const remaining = await adminPool.query("SELECT 1 FROM projects WHERE organization_id = $1", [tempOrg]);
  assert.equal(remaining.rowCount, 0);
  const memberships = await adminPool.query("SELECT 1 FROM organization_memberships WHERE organization_id = $1", [tempOrg]);
  assert.equal(memberships.rowCount, 0);
});
