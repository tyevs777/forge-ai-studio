import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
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
  MAX_PROJECT_FILE_BYTES,
  MAX_PROJECT_FILE_COUNT,
  MAX_PROJECT_TOTAL_BYTES,
  ProjectFileConflictError,
  ProjectFileQuotaError,
  ProjectFileValidationError,
  sha256Hex,
} from "../../src/server/projects/file-content-rules";
import {
  createTextProjectFile,
  deleteProjectFileWithContent,
  readProjectFileContent,
  updateProjectFileContent,
  type FileContentDependencies,
} from "../../src/server/projects/file-content-ops";
import { listProjectFiles } from "../../src/server/projects/file-store";
import { createLocalObjectStorage } from "../../src/server/storage/local-object-storage";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-file-content-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-file-content-runtime" });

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
let storageRoot = "";
let deps: FileContentDependencies;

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

async function storedBlobCount(root: string): Promise<number> {
  let count = 0;
  async function walk(directory: string) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(path.join(directory, entry.name));
      else if (!entry.name.endsWith(".tmp")) count += 1;
    }
  }
  await walk(root);
  return count;
}

async function createProject(organizationId: string, actorUserId: string, name: string): Promise<string> {
  const result = await adminPool.query<{ id: string }>(
    "INSERT INTO projects(organization_id, created_by, name) VALUES ($1, $2, $3) RETURNING id",
    [organizationId, actorUserId, name],
  );
  return result.rows[0].id;
}

before(async () => {
  ownerA = await createUser("file-owner-a");
  adminA = await createUser("file-admin-a");
  memberA = await createUser("file-member-a");
  suspendedA = await createUser("file-suspended-a");
  outsider = await createUser("file-outsider");
  ownerB = await createUser("file-owner-b");

  organizationIds.push(orgA, orgB);
  await adminPool.query(
    "INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'File Org A', $2, $3), ($4, 'File Org B', $5, $6)",
    [orgA, `file-org-a-${suffix}`, ownerA, orgB, `file-org-b-${suffix}`, ownerB],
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
  storageRoot = await mkdtemp(path.join(tmpdir(), "forge-file-content-"));
  deps = { runTenantTransaction: withAuthorizedTenantContext, storage: createLocalObjectStorage(storageRoot) };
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

test("text files create, read, update with optimistic concurrency and delete with audit", async () => {
  const projectId = await createProject(orgA, memberA, "Content CRUD");
  const created = await createTextProjectFile(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "src/hello.ts",
    content: "export const hello = 'world';\n",
  });
  assert.equal(created.path, "src/hello.ts");
  assert.equal(created.sizeBytes, Buffer.byteLength("export const hello = 'world';\n", "utf8"));
  assert.equal(created.contentSha256, sha256Hex("export const hello = 'world';\n"));
  assert.match(created.objectKey, new RegExp(`^org/${orgA}/project/${projectId}/files/${created.id}/`));
  assert.deepEqual(await deps.storage.get(created.objectKey), Buffer.from("export const hello = 'world';\n", "utf8"));

  const createdAudit = await adminPool.query<{ metadata: { path: string } }>(
    "SELECT metadata FROM audit_logs WHERE organization_id = $1 AND action = 'project_file.created' AND resource_id = $2",
    [orgA, created.id],
  );
  assert.equal(createdAudit.rowCount, 1);
  assert.equal(createdAudit.rows[0].metadata.path, "src/hello.ts");

  const read = await readProjectFileContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
  });
  assert.equal(read?.content, "export const hello = 'world';\n");
  assert.equal(read?.file.id, created.id);

  const listed = await withAuthorizedTenantContext(memberA, orgA, "project:read", (client) =>
    listProjectFiles(client, { organizationId: orgA, projectId }),
  );
  assert.deepEqual(listed.map((file) => file.path), ["src/hello.ts"]);

  const updatedContent = "export const hello = 'forge';\n";
  const updated = await updateProjectFileContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
    content: updatedContent,
    expectedSha256: created.contentSha256,
  });
  assert.equal(updated?.contentSha256, sha256Hex(updatedContent));
  assert.notEqual(updated?.objectKey, created.objectKey);
  assert.equal(await deps.storage.get(created.objectKey), null);
  assert.deepEqual(await deps.storage.get(updated!.objectKey), Buffer.from(updatedContent, "utf8"));

  await assert.rejects(
    updateProjectFileContent(deps, {
      organizationId: orgA,
      actorUserId: memberA,
      projectId,
      fileId: created.id,
      content: "stale write",
      expectedSha256: created.contentSha256,
    }),
    ProjectFileConflictError,
  );
  const afterConflict = await readProjectFileContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
  });
  assert.equal(afterConflict?.content, updatedContent);
  assert.equal(await storedBlobCount(storageRoot), 1);

  const deleted = await deleteProjectFileWithContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
  });
  assert.equal(deleted, true);
  assert.equal(await deps.storage.get(updated!.objectKey), null);
  const afterDelete = await readProjectFileContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
  });
  assert.equal(afterDelete, null);
  const deletedAgain = await deleteProjectFileWithContent(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    fileId: created.id,
  });
  assert.equal(deletedAgain, false);

  const auditActions = await adminPool.query<{ action: string }>(
    "SELECT action FROM audit_logs WHERE organization_id = $1 AND resource_id = $2 ORDER BY id",
    [orgA, created.id],
  );
  assert.deepEqual(
    auditActions.rows.map((row) => row.action),
    ["project_file.created", "project_file.updated", "project_file.deleted"],
  );
});

test("validation, duplicate paths and duplicate content are handled without orphan blobs", async () => {
  const blobsBefore = await storedBlobCount(storageRoot);
  const projectId = await createProject(orgA, memberA, "Content Validation");

  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId, path: "../escape.ts", content: "x" }),
    ProjectFileValidationError,
  );
  await assert.rejects(
    createTextProjectFile(deps, {
      organizationId: orgA,
      actorUserId: memberA,
      projectId,
      path: "big.txt",
      content: "a".repeat(MAX_PROJECT_FILE_BYTES + 1),
    }),
    ProjectFileValidationError,
  );
  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId, path: "bin.txt", content: "a\u0000b" }),
    ProjectFileValidationError,
  );
  assert.equal(await storedBlobCount(storageRoot), blobsBefore);

  const first = await createTextProjectFile(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "notes/a.txt",
    content: "same content",
  });
  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId, path: "notes/a.txt", content: "different" }),
    /already exists/,
  );
  const second = await createTextProjectFile(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "notes/b.txt",
    content: "same content",
  });
  assert.notEqual(first.objectKey, second.objectKey);
  assert.equal(await storedBlobCount(storageRoot), blobsBefore + 2);
});

test("project file storage and count quotas reject writes and clean up blobs", async () => {
  const blobsBefore = await storedBlobCount(storageRoot);
  const projectId = await createProject(orgA, memberA, "Content Quota");
  const fillCount = Math.ceil(MAX_PROJECT_TOTAL_BYTES / MAX_PROJECT_FILE_BYTES);
  await adminPool.query(
    `INSERT INTO project_files(organization_id, project_id, path, object_key, content_sha256, size_bytes)
     SELECT $1, $2, 'fill/' || g || '.txt', 'quota-fill/' || g, $3, $4 FROM generate_series(1, $5) AS g`,
    [orgA, projectId, "a".repeat(64), MAX_PROJECT_FILE_BYTES, fillCount],
  );
  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId, path: "over.txt", content: "x" }),
    ProjectFileQuotaError,
  );
  assert.equal(await storedBlobCount(storageRoot), blobsBefore);

  const countProjectId = await createProject(orgA, memberA, "Content Count Quota");
  await adminPool.query(
    `INSERT INTO project_files(organization_id, project_id, path, object_key, content_sha256, size_bytes)
     SELECT $1, $2, 'fill/' || g || '.txt', 'count-fill/' || g, $3, 0 FROM generate_series(1, $4) AS g`,
    [orgA, countProjectId, "b".repeat(64), MAX_PROJECT_FILE_COUNT],
  );
  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId: countProjectId, path: "one-more.txt", content: "" }),
    ProjectFileQuotaError,
  );
  assert.equal(await storedBlobCount(storageRoot), blobsBefore);
});

test("file content operations deny non-members and cross-tenant project access", async () => {
  const blobsBefore = await storedBlobCount(storageRoot);
  const projectId = await createProject(orgA, memberA, "Content Authz");
  const file = await createTextProjectFile(deps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "auth.txt",
    content: "secret",
  });

  await assert.rejects(
    readProjectFileContent(deps, { organizationId: orgA, actorUserId: outsider, projectId, fileId: file.id }),
    /Forbidden: active organization membership required/,
  );
  await assert.rejects(
    updateProjectFileContent(deps, {
      organizationId: orgA,
      actorUserId: suspendedA,
      projectId,
      fileId: file.id,
      content: "tampered",
    }),
    /Forbidden: active organization membership required/,
  );
  await assert.rejects(
    deleteProjectFileWithContent(deps, { organizationId: orgA, actorUserId: ownerB, projectId, fileId: file.id }),
    /Forbidden: active organization membership required/,
  );
  await assert.rejects(
    readProjectFileContent(deps, { organizationId: orgA, actorUserId: memberA, projectId: projectB, fileId: file.id }),
    /Project not found in this organization/,
  );
  await assert.rejects(
    createTextProjectFile(deps, { organizationId: orgA, actorUserId: memberA, projectId: projectB, path: "x.txt", content: "x" }),
    /Project not found in this organization/,
  );
  await assert.rejects(
    updateProjectFileContent(deps, {
      organizationId: orgA,
      actorUserId: memberA,
      projectId: projectB,
      fileId: file.id,
      content: "x",
    }),
    /Project not found in this organization/,
  );
  assert.equal(await storedBlobCount(storageRoot), blobsBefore + 1);

  const survivor = await readProjectFileContent(deps, {
    organizationId: orgA,
    actorUserId: adminA,
    projectId,
    fileId: file.id,
  });
  assert.equal(survivor?.content, "secret");
});
