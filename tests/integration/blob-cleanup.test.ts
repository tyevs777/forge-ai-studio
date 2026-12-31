import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import {
  assertMembershipAuthorizes,
  type OrganizationAction,
  type OrganizationRole,
} from "../../src/server/auth/authorization";
import {
  createTextProjectFile,
  type FileContentDependencies,
} from "../../src/server/projects/file-content-ops";
import {
  deleteOrganizationWithBlobCleanup,
  deleteProjectWithBlobCleanup,
  type BlobCleanupDependencies,
} from "../../src/server/storage/blob-cleanup-ops";
import { createLocalObjectStorage } from "../../src/server/storage/local-object-storage";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-cleanup-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-cleanup-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];

const ownerA = randomUUID();
const memberA = randomUUID();
const ownerB = randomUUID();

const orgA = randomUUID();
const orgB = randomUUID();

let storageRoot = "";
let storage: ReturnType<typeof createLocalObjectStorage>;
let fileDeps: FileContentDependencies;
let cleanupDeps: BlobCleanupDependencies;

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

async function createProject(organizationId: string, actorUserId: string, name: string): Promise<string> {
  const result = await adminPool.query<{ id: string }>(
    "INSERT INTO projects(organization_id, created_by, name) VALUES ($1, $2, $3) RETURNING id",
    [organizationId, actorUserId, name],
  );
  return result.rows[0].id;
}

before(async () => {
  for (const [id, label] of [
    [ownerA, "cleanup-owner-a"],
    [memberA, "cleanup-member-a"],
    [ownerB, "cleanup-owner-b"],
  ] as const) {
    await adminPool.query("INSERT INTO users(id, email, display_name) VALUES ($1, $2, $3)", [
      id,
      `${label}-${suffix}@example.test`,
      label,
    ]);
    userIds.push(id);
  }

  organizationIds.push(orgA, orgB);
  await adminPool.query(
    "INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'Cleanup Org A', $2, $3), ($4, 'Cleanup Org B', $5, $6)",
    [orgA, `cleanup-org-a-${suffix}`, ownerA, orgB, `cleanup-org-b-${suffix}`, ownerB],
  );
  await adminPool.query(
    `INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES
      ($1, $2, 'owner', 'active'),
      ($1, $3, 'member', 'active'),
      ($4, $5, 'owner', 'active')`,
    [orgA, ownerA, memberA, orgB, ownerB],
  );

  storageRoot = await mkdtemp(path.join(tmpdir(), "forge-blob-cleanup-"));
  storage = createLocalObjectStorage(storageRoot);
  fileDeps = { runTenantTransaction: withAuthorizedTenantContext, storage };
  cleanupDeps = { runTenantTransaction: withAuthorizedTenantContext, storage };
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
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true });
});

test("deleting a project checks permission, removes file blobs and returns false when missing", async () => {
  const projectId = await createProject(orgA, ownerA, "Cleanup Project A");
  const first = await createTextProjectFile(fileDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
    path: "src/a.ts",
    content: "export const a = 1;\n",
  });
  const second = await createTextProjectFile(fileDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
    path: "src/b.ts",
    content: "export const b = 2;\n",
  });
  assert.ok(await storage.get(first.objectKey));
  assert.ok(await storage.get(second.objectKey));

  await assert.rejects(
    deleteProjectWithBlobCleanup(cleanupDeps, {
      organizationId: orgA,
      actorUserId: memberA,
      projectId,
    }),
    /Forbidden/,
  );
  assert.ok(await storage.get(first.objectKey));
  assert.ok(await storage.get(second.objectKey));

  const deleted = await deleteProjectWithBlobCleanup(cleanupDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
  });
  assert.equal(deleted, true);
  assert.equal(await storage.get(first.objectKey), null);
  assert.equal(await storage.get(second.objectKey), null);
  const remaining = await adminPool.query<{ projects: number; files: number }>(
    "SELECT (SELECT COUNT(*)::int FROM projects WHERE id = $1) AS projects, (SELECT COUNT(*)::int FROM project_files WHERE project_id = $1) AS files",
    [projectId],
  );
  assert.equal(remaining.rows[0].projects, 0);
  assert.equal(remaining.rows[0].files, 0);

  const deletedAgain = await deleteProjectWithBlobCleanup(cleanupDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
  });
  assert.equal(deletedAgain, false);

  const otherProject = await createProject(orgA, ownerA, "Cleanup Unrelated Project");
  const otherFile = await createTextProjectFile(fileDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId: otherProject,
    path: "keep.txt",
    content: "keep\n",
  });
  const missing = await deleteProjectWithBlobCleanup(cleanupDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId: randomUUID(),
  });
  assert.equal(missing, false);
  assert.ok(await storage.get(otherFile.objectKey));
});

test("deleting an organization removes all project file blobs and metadata", async () => {
  const orgC = randomUUID();
  organizationIds.push(orgC);
  await adminPool.query(
    "INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'Cleanup Org C', $2, $3)",
    [orgC, `cleanup-org-c-${suffix}`, ownerA],
  );
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')",
    [orgC, ownerA],
  );
  const projectOne = await createProject(orgC, ownerA, "Cleanup C One");
  const projectTwo = await createProject(orgC, ownerA, "Cleanup C Two");
  const fileOne = await createTextProjectFile(fileDeps, {
    organizationId: orgC,
    actorUserId: ownerA,
    projectId: projectOne,
    path: "one.txt",
    content: "one\n",
  });
  const fileTwo = await createTextProjectFile(fileDeps, {
    organizationId: orgC,
    actorUserId: ownerA,
    projectId: projectTwo,
    path: "two.txt",
    content: "two\n",
  });
  assert.ok(await storage.get(fileOne.objectKey));
  assert.ok(await storage.get(fileTwo.objectKey));

  await assert.rejects(
    deleteOrganizationWithBlobCleanup(cleanupDeps, {
      organizationId: orgC,
      actorUserId: memberA,
    }),
    /Forbidden/,
  );
  assert.ok(await storage.get(fileOne.objectKey));

  const deleted = await deleteOrganizationWithBlobCleanup(cleanupDeps, {
    organizationId: orgC,
    actorUserId: ownerA,
  });
  assert.equal(deleted, true);
  assert.equal(await storage.get(fileOne.objectKey), null);
  assert.equal(await storage.get(fileTwo.objectKey), null);
  const remaining = await adminPool.query<{ organizations: number; projects: number; files: number }>(
    "SELECT (SELECT COUNT(*)::int FROM organizations WHERE id = $1) AS organizations, (SELECT COUNT(*)::int FROM projects WHERE organization_id = $1) AS projects, (SELECT COUNT(*)::int FROM project_files WHERE organization_id = $1) AS files",
    [orgC],
  );
  assert.equal(remaining.rows[0].organizations, 0);
  assert.equal(remaining.rows[0].projects, 0);
  assert.equal(remaining.rows[0].files, 0);
});

test("blob cleanup failures do not fail the committed deletion", async () => {
  const projectId = await createProject(orgA, ownerA, "Cleanup Failure Project");
  const file = await createTextProjectFile(fileDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
    path: "stuck.txt",
    content: "stuck\n",
  });

  const failingDeps: BlobCleanupDependencies = {
    runTenantTransaction: withAuthorizedTenantContext,
    storage: {
      delete: async () => {
        throw new Error("storage unavailable");
      },
    },
  };
  const deleted = await deleteProjectWithBlobCleanup(failingDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
  });
  assert.equal(deleted, true);
  const remaining = await adminPool.query<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM projects WHERE id = $1",
    [projectId],
  );
  assert.equal(remaining.rows[0].count, 0);
  assert.ok(await storage.get(file.objectKey));
});
