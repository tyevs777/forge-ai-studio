import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import {
  createProjectFile,
  deleteProjectFile,
  getProjectFile,
  listProjectFiles,
  updateProjectFileMetadata,
} from "../../src/server/projects/file-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 2, application_name: "forge-ai-studio-files-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-files-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

async function seedTenant(label: string): Promise<{
  userId: string;
  organizationId: string;
  projectId: string;
}> {
  const userId = randomUUID();
  const organizationId = randomUUID();
  const projectId = randomUUID();
  await adminPool.query("INSERT INTO users(id, email, display_name) VALUES ($1, $2, $3)", [
    userId,
    `${label}-${suffix}@example.test`,
    label,
  ]);
  await adminPool.query("INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, $2, $3, $4)", [
    organizationId,
    `Files Org ${label}`,
    `files-org-${label}-${organizationId.slice(0, 8)}`,
    userId,
  ]);
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')",
    [organizationId, userId],
  );
  await adminPool.query(
    "INSERT INTO projects(id, organization_id, created_by, name) VALUES ($1, $2, $3, $4)",
    [projectId, organizationId, userId, `Files Project ${label}`],
  );
  userIds.push(userId);
  organizationIds.push(organizationId);
  return { userId, organizationId, projectId };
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

test("project file store creates, reads, lists, updates and deletes metadata scoped to a project", async () => {
  const { userId, organizationId, projectId } = await seedTenant("crud");
  await withTenantContext(organizationId, userId, async (client) => {
    const created = await createProjectFile(client, {
      organizationId,
      projectId,
      path: "src/index.ts",
      objectKey: `org/${organizationId}/project/${projectId}/src/index.ts`,
      contentSha256: SHA_A,
      sizeBytes: 1234,
    });
    assert.equal(created.organizationId, organizationId);
    assert.equal(created.projectId, projectId);
    assert.equal(created.path, "src/index.ts");
    assert.equal(created.objectKey, `org/${organizationId}/project/${projectId}/src/index.ts`);
    assert.equal(created.contentSha256, SHA_A);
    assert.equal(created.sizeBytes, 1234);
    assert.ok(created.createdAt instanceof Date);
    assert.ok(created.updatedAt instanceof Date);

    await createProjectFile(client, {
      organizationId,
      projectId,
      path: "README.md",
      objectKey: `org/${organizationId}/project/${projectId}/README.md`,
      contentSha256: SHA_A,
      sizeBytes: 0,
    });

    const byId = await getProjectFile(client, { organizationId, projectId, fileId: created.id });
    assert.equal(byId?.id, created.id);
    const byPath = await getProjectFile(client, { organizationId, projectId, path: "src/index.ts" });
    assert.equal(byPath?.id, created.id);
    assert.equal(await getProjectFile(client, { organizationId, projectId, path: "missing.ts" }), null);

    const listed = await listProjectFiles(client, { organizationId, projectId });
    assert.deepEqual(
      listed.map((file) => file.path),
      ["README.md", "src/index.ts"],
    );

    const updated = await updateProjectFileMetadata(client, {
      organizationId,
      projectId,
      fileId: created.id,
      contentSha256: SHA_B,
      sizeBytes: 2048,
    });
    assert.equal(updated.contentSha256, SHA_B);
    assert.equal(updated.sizeBytes, 2048);
    assert.equal(updated.objectKey, created.objectKey);
    assert.equal(updated.path, created.path);
    assert.ok(updated.updatedAt.getTime() >= created.updatedAt.getTime());

    const movedObject = await updateProjectFileMetadata(client, {
      organizationId,
      projectId,
      fileId: created.id,
      objectKey: `org/${organizationId}/project/${projectId}/src/index-v2.ts`,
    });
    assert.equal(movedObject.objectKey, `org/${organizationId}/project/${projectId}/src/index-v2.ts`);

    await assert.rejects(
      updateProjectFileMetadata(client, { organizationId, projectId, fileId: created.id }),
      /At least one/,
    );
    await assert.rejects(
      updateProjectFileMetadata(client, { organizationId, projectId, fileId: randomUUID(), sizeBytes: 1 }),
      /Project file not found/,
    );

    await assert.rejects(
      createProjectFile(client, {
        organizationId,
        projectId,
        path: "/absolute.ts",
        objectKey: `org/${organizationId}/absolute`,
        contentSha256: SHA_A,
        sizeBytes: 1,
      }),
      /File path/,
    );
    await assert.rejects(
      createProjectFile(client, {
        organizationId,
        projectId,
        path: "bad-sha.ts",
        objectKey: `org/${organizationId}/bad-sha`,
        contentSha256: "A".repeat(64),
        sizeBytes: 1,
      }),
      /SHA-256/,
    );
    await assert.rejects(
      createProjectFile(client, {
        organizationId,
        projectId,
        path: "negative.ts",
        objectKey: `org/${organizationId}/negative`,
        contentSha256: SHA_A,
        sizeBytes: -1,
      }),
      /size/,
    );
    await assert.rejects(
      getProjectFile(client, { organizationId, projectId }),
      /exactly one/,
    );
    await assert.rejects(
      getProjectFile(client, { organizationId, projectId, fileId: created.id, path: "src/index.ts" }),
      /exactly one/,
    );

    assert.equal(await deleteProjectFile(client, { organizationId, projectId, fileId: created.id }), true);
    assert.equal(await deleteProjectFile(client, { organizationId, projectId, fileId: created.id }), false);
    assert.equal(await deleteProjectFile(client, { organizationId, projectId, path: "README.md" }), true);
    assert.deepEqual(await listProjectFiles(client, { organizationId, projectId }), []);
  });
});

test("duplicate paths and object keys return friendly errors from unique violations", async () => {
  const { userId, organizationId, projectId } = await seedTenant("duplicates");
  const objectKey = `org/${organizationId}/project/${projectId}/one.ts`;
  await withTenantContext(organizationId, userId, (client) =>
    createProjectFile(client, {
      organizationId,
      projectId,
      path: "src/one.ts",
      objectKey,
      contentSha256: SHA_A,
      sizeBytes: 10,
    }),
  );

  await assert.rejects(
    withTenantContext(organizationId, userId, (client) =>
      createProjectFile(client, {
        organizationId,
        projectId,
        path: "src/one.ts",
        objectKey: `org/${organizationId}/project/${projectId}/other-key.ts`,
        contentSha256: SHA_A,
        sizeBytes: 10,
      }),
    ),
    /already exists in this project/,
  );

  await assert.rejects(
    withTenantContext(organizationId, userId, (client) =>
      createProjectFile(client, {
        organizationId,
        projectId,
        path: "src/other.ts",
        objectKey,
        contentSha256: SHA_A,
        sizeBytes: 10,
      }),
    ),
    /Object key is already in use/,
  );
});

test("project files are isolated by organization and project under RLS and store checks", async () => {
  const tenantA = await seedTenant("iso-a");
  const tenantB = await seedTenant("iso-b");

  let fileAId = "";
  await withTenantContext(tenantA.organizationId, tenantA.userId, async (client) => {
    const file = await createProjectFile(client, {
      organizationId: tenantA.organizationId,
      projectId: tenantA.projectId,
      path: "secret.ts",
      objectKey: `org/${tenantA.organizationId}/secret.ts`,
      contentSha256: SHA_A,
      sizeBytes: 32,
    });
    fileAId = file.id;

    // Tenant A context cannot read or mutate tenant B's project or files.
    await assert.rejects(
      listProjectFiles(client, { organizationId: tenantB.organizationId, projectId: tenantB.projectId }),
      /Project not found/,
    );
    await assert.rejects(
      getProjectFile(client, {
        organizationId: tenantB.organizationId,
        projectId: tenantB.projectId,
        fileId: randomUUID(),
      }),
      /Project not found/,
    );
    await assert.rejects(
      createProjectFile(client, {
        organizationId: tenantB.organizationId,
        projectId: tenantB.projectId,
        path: "cross.ts",
        objectKey: `org/${tenantB.organizationId}/cross.ts`,
        contentSha256: SHA_A,
        sizeBytes: 1,
      }),
      /Project not found/,
    );

    // A project from another organization cannot be targeted through this organization's id.
    await assert.rejects(
      createProjectFile(client, {
        organizationId: tenantA.organizationId,
        projectId: tenantB.projectId,
        path: "cross-project.ts",
        objectKey: `org/${tenantA.organizationId}/cross-project.ts`,
        contentSha256: SHA_A,
        sizeBytes: 1,
      }),
      /Project not found/,
    );
  });

  await withTenantContext(tenantB.organizationId, tenantB.userId, async (client) => {
    const rows = await client.query("SELECT id FROM project_files WHERE organization_id = $1", [tenantA.organizationId]);
    assert.equal(rows.rowCount, 0);
    const updated = await client.query("UPDATE project_files SET path = 'tampered.ts' WHERE id = $1", [fileAId]);
    const deleted = await client.query("DELETE FROM project_files WHERE id = $1", [fileAId]);
    assert.equal(updated.rowCount, 0);
    assert.equal(deleted.rowCount, 0);
  });

  const withoutContext = await runtimePool.query("SELECT id FROM project_files WHERE id = $1", [fileAId]);
  assert.equal(withoutContext.rowCount, 0);

  const survivor = await adminPool.query<{ path: string }>("SELECT path FROM project_files WHERE id = $1", [fileAId]);
  assert.equal(survivor.rows[0]?.path, "secret.ts");
});

test("database constraints align with file metadata validation and reject cross-tenant writes", async () => {
  const { userId, organizationId, projectId } = await seedTenant("constraints");
  const other = await seedTenant("constraints-other");

  const insertInTenant = (row: {
    organizationId: string;
    projectId: string;
    path: string;
    objectKey: string;
    sha: string;
    size: number;
  }) =>
    withTenantContext(organizationId, userId, (client) =>
      client.query(
        `INSERT INTO project_files(organization_id, project_id, path, object_key, content_sha256, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [row.organizationId, row.projectId, row.path, row.objectKey, row.sha, row.size],
      ),
    );

  await assert.rejects(
    insertInTenant({ organizationId, projectId, path: "/etc/passwd", objectKey: "k1", sha: SHA_A, size: 1 }),
    /check constraint/,
  );
  await assert.rejects(
    insertInTenant({ organizationId, projectId, path: "a/../b", objectKey: "k2", sha: SHA_A, size: 1 }),
    /check constraint/,
  );
  await assert.rejects(
    insertInTenant({ organizationId, projectId, path: "valid-path.ts", objectKey: "k3", sha: "A".repeat(64), size: 1 }),
    /check constraint/,
  );
  await assert.rejects(
    insertInTenant({ organizationId, projectId, path: "valid-path.ts", objectKey: "k4", sha: SHA_A, size: -1 }),
    /check constraint/,
  );

  // RLS blocks writing rows for another organization even when the project exists.
  await assert.rejects(
    insertInTenant({
      organizationId: other.organizationId,
      projectId: other.projectId,
      path: "cross.ts",
      objectKey: "cross-key",
      sha: SHA_A,
      size: 1,
    }),
    /row-level security/,
  );

  // The composite foreign key blocks pairing this organization with another tenant's project.
  await assert.rejects(
    insertInTenant({
      organizationId,
      projectId: other.projectId,
      path: "cross-project.ts",
      objectKey: "cross-project-key",
      sha: SHA_A,
      size: 1,
    }),
    /foreign key/,
  );
});
