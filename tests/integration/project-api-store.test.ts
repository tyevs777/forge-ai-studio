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
  ProjectValidationError,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from "../../src/server/projects/project-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-project-api-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-project-api-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];

const orgA = randomUUID();
const orgB = randomUUID();
const projectB = randomUUID();

let ownerA = "";
let adminA = "";
let memberA = "";
let suspendedA = "";
let outsider = "";
let ownerB = "";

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

/**
 * Mirrors withAuthorizedTenantTransaction using the runtime role so the store can be exercised
 * without importing the server-only auth wrapper. Uses assertMembershipAuthorizes directly.
 */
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
    const membership = row
      ? { organizationId: row.organization_id, userId: row.user_id, role: row.role }
      : null;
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
  ownerA = await createUser("project-owner-a");
  adminA = await createUser("project-admin-a");
  memberA = await createUser("project-member-a");
  suspendedA = await createUser("project-suspended-a");
  outsider = await createUser("project-outsider");
  ownerB = await createUser("project-owner-b");

  organizationIds.push(orgA, orgB);
  await adminPool.query(
    "INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'Project Org A', $2, $3), ($4, 'Project Org B', $5, $6)",
    [orgA, `project-org-a-${suffix}`, ownerA, orgB, `project-org-b-${suffix}`, ownerB],
  );
  await adminPool.query(
    `INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES
      ($1, $2, 'owner', 'active'),
      ($1, $3, 'admin', 'active'),
      ($1, $4, 'member', 'active'),
      ($1, $5, 'member', 'suspended'),
      ($6, $7, 'owner', 'active')`,
    [orgA, ownerA, adminA, memberA, suspendedA, orgB, ownerB],
  );
  await adminPool.query(
    "INSERT INTO projects(id, organization_id, created_by, name) VALUES ($1, $2, $3, 'Project B')",
    [projectB, orgB, ownerB],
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

test("project store creates, lists, gets, updates and deletes within authorized tenant context", async () => {
  const created = await withAuthorizedTenantContext(memberA, orgA, "project:create", (client) =>
    createProject(client, {
      organizationId: orgA,
      actorUserId: memberA,
      name: "  Alpha  ",
      description: "  first project  ",
    }),
  );
  assert.equal(created.organizationId, orgA);
  assert.equal(created.name, "Alpha");
  assert.equal(created.description, "first project");
  assert.equal(created.status, "active");

  const listed = await withAuthorizedTenantContext(memberA, orgA, "project:read", (client) =>
    listProjects(client, { organizationId: orgA }),
  );
  assert.ok(listed.some((project) => project.id === created.id));

  const fetched = await withAuthorizedTenantContext(memberA, orgA, "project:read", (client) =>
    getProject(client, { organizationId: orgA, projectId: created.id }),
  );
  assert.equal(fetched?.id, created.id);
  assert.equal(fetched?.name, "Alpha");

  const updated = await withAuthorizedTenantContext(memberA, orgA, "project:update", (client) =>
    updateProject(client, {
      organizationId: orgA,
      projectId: created.id,
      name: "  Beta  ",
      description: "updated description",
      status: "archived",
    }),
  );
  assert.equal(updated?.name, "Beta");
  assert.equal(updated?.description, "updated description");
  assert.equal(updated?.status, "archived");

  const partiallyUpdated = await withAuthorizedTenantContext(memberA, orgA, "project:update", (client) =>
    updateProject(client, {
      organizationId: orgA,
      projectId: created.id,
      description: "only description changed",
    }),
  );
  assert.equal(partiallyUpdated?.name, "Beta");
  assert.equal(partiallyUpdated?.description, "only description changed");
  assert.equal(partiallyUpdated?.status, "archived");

  const deleted = await withAuthorizedTenantContext(adminA, orgA, "project:delete", (client) =>
    deleteProject(client, { organizationId: orgA, projectId: created.id }),
  );
  assert.equal(deleted, true);

  const missing = await withAuthorizedTenantContext(adminA, orgA, "project:read", (client) =>
    getProject(client, { organizationId: orgA, projectId: created.id }),
  );
  assert.equal(missing, null);

  const deletedAgain = await withAuthorizedTenantContext(adminA, orgA, "project:delete", (client) =>
    deleteProject(client, { organizationId: orgA, projectId: created.id }),
  );
  assert.equal(deletedAgain, false);
});

test("project store validates create and update input", async () => {
  await assert.rejects(
    withAuthorizedTenantContext(memberA, orgA, "project:create", (client) =>
      createProject(client, { organizationId: orgA, actorUserId: memberA, name: "   " }),
    ),
    (error: unknown) =>
      error instanceof ProjectValidationError && /Project name must contain between 1 and 120 characters/.test(error.message),
  );

  await assert.rejects(
    withAuthorizedTenantContext(memberA, orgA, "project:create", (client) =>
      createProject(client, {
        organizationId: orgA,
        actorUserId: memberA,
        name: "Valid",
        description: "a".repeat(10_001),
      }),
    ),
    (error: unknown) =>
      error instanceof ProjectValidationError && /Project description must not exceed 10,000 characters/.test(error.message),
  );

  const project = await withAuthorizedTenantContext(memberA, orgA, "project:create", (client) =>
    createProject(client, { organizationId: orgA, actorUserId: memberA, name: "Validation target" }),
  );

  await assert.rejects(
    withAuthorizedTenantContext(memberA, orgA, "project:update", (client) =>
      updateProject(client, { organizationId: orgA, projectId: project.id }),
    ),
    (error: unknown) =>
      error instanceof ProjectValidationError && error.message === "At least one project field must be provided.",
  );

  await assert.rejects(
    withAuthorizedTenantContext(memberA, orgA, "project:update", (client) =>
      updateProject(client, { organizationId: orgA, projectId: project.id, status: "deleted" }),
    ),
    (error: unknown) =>
      error instanceof ProjectValidationError && error.message === "Project status must be either active or archived.",
  );
});

test("project store denies cross-tenant access through membership checks and tenant scoping", async () => {
  await assert.rejects(
    withAuthorizedTenantContext(ownerA, orgB, "project:read", (client) =>
      listProjects(client, { organizationId: orgB }),
    ),
    /Forbidden: active organization membership required/,
  );

  await assert.rejects(
    withAuthorizedTenantContext(ownerA, orgB, "project:create", (client) =>
      createProject(client, { organizationId: orgB, actorUserId: ownerA, name: "Cross tenant" }),
    ),
    /Forbidden: active organization membership required/,
  );

  const listed = await withAuthorizedTenantContext(ownerA, orgA, "project:read", (client) =>
    listProjects(client, { organizationId: orgA }),
  );
  assert.equal(listed.some((project) => project.id === projectB), false);

  const fetched = await withAuthorizedTenantContext(ownerA, orgA, "project:read", (client) =>
    getProject(client, { organizationId: orgA, projectId: projectB }),
  );
  assert.equal(fetched, null);

  const updated = await withAuthorizedTenantContext(ownerA, orgA, "project:update", (client) =>
    updateProject(client, { organizationId: orgA, projectId: projectB, name: "Tampered" }),
  );
  assert.equal(updated, null);

  const deleted = await withAuthorizedTenantContext(ownerA, orgA, "project:delete", (client) =>
    deleteProject(client, { organizationId: orgA, projectId: projectB }),
  );
  assert.equal(deleted, false);

  const survivor = await adminPool.query<{ name: string; organization_id: string }>(
    "SELECT name, organization_id FROM projects WHERE id = $1",
    [projectB],
  );
  assert.equal(survivor.rows[0]?.name, "Project B");
  assert.equal(survivor.rows[0]?.organization_id, orgB);
});

test("project store denies non-members, suspended members and member deletes", async () => {
  await assert.rejects(
    withAuthorizedTenantContext(outsider, orgA, "project:read", (client) =>
      listProjects(client, { organizationId: orgA }),
    ),
    /Forbidden: active organization membership required/,
  );

  await assert.rejects(
    withAuthorizedTenantContext(suspendedA, orgA, "project:read", (client) =>
      listProjects(client, { organizationId: orgA }),
    ),
    /Forbidden: active organization membership required/,
  );

  const project = await withAuthorizedTenantContext(memberA, orgA, "project:create", (client) =>
    createProject(client, { organizationId: orgA, actorUserId: memberA, name: "Member owned" }),
  );

  await assert.rejects(
    withAuthorizedTenantContext(memberA, orgA, "project:delete", (client) =>
      deleteProject(client, { organizationId: orgA, projectId: project.id }),
    ),
    /Forbidden: organization permission required/,
  );

  const survivor = await withAuthorizedTenantContext(ownerA, orgA, "project:read", (client) =>
    getProject(client, { organizationId: orgA, projectId: project.id }),
  );
  assert.equal(survivor?.id, project.id);

  const deletedByOwner = await withAuthorizedTenantContext(ownerA, orgA, "project:delete", (client) =>
    deleteProject(client, { organizationId: orgA, projectId: project.id }),
  );
  assert.equal(deletedByOwner, true);
});
