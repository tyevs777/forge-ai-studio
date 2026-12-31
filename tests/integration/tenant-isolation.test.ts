import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 2, application_name: "forge-ai-studio-integration-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 2, application_name: "forge-ai-studio-integration-runtime" });

const suffix = randomUUID();
const orgA = randomUUID();
const orgB = randomUUID();
const userA = randomUUID();
const userB = randomUUID();
const projectA = randomUUID();
const projectB = randomUUID();

async function withTenantContext<T>(
  organizationId: string | null,
  userId: string | null,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await runtimePool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.current_user_id',$1,true), set_config('app.current_organization_id',$2,true)",
      [userId ?? "", organizationId ?? ""],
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

before(async () => {
  await adminPool.query(
    "INSERT INTO users(id,email,display_name) VALUES ($1,$2,'Owner A'),($3,$4,'Owner B')",
    [userA, `owner-a-${suffix}@example.test`, userB, `owner-b-${suffix}@example.test`],
  );
  await adminPool.query(
    "INSERT INTO organizations(id,name,slug,created_by) VALUES ($1,'Org A',$2,$3),($4,'Org B',$5,$6)",
    [orgA, `org-a-${suffix}`, userA, orgB, `org-b-${suffix}`, userB],
  );
  await adminPool.query(
    "INSERT INTO organization_memberships(organization_id,user_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner')",
    [orgA, userA, orgB, userB],
  );
  await adminPool.query(
    "INSERT INTO projects(id,organization_id,created_by,name) VALUES ($1,$2,$3,'Project A'),($4,$5,$6,'Project B')",
    [projectA, orgA, userA, projectB, orgB, userB],
  );
});

after(async () => {
  await adminPool.query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [[orgA, orgB]]);
  await adminPool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[userA, userB]]);
  await adminPool.end();
  await runtimePool.end();
});

test("runtime role is not superuser and cannot bypass RLS", async () => {
  const result = await runtimePool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
    "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  assert.equal(result.rows[0]?.rolsuper, false);
  assert.equal(result.rows[0]?.rolbypassrls, false);
});

test("runtime role sees no tenant rows without tenant context", async () => {
  const organizations = await runtimePool.query(
    "SELECT id FROM organizations WHERE id = ANY($1::uuid[])",
    [[orgA, orgB]],
  );
  const projects = await runtimePool.query(
    "SELECT id FROM projects WHERE id = ANY($1::uuid[])",
    [[projectA, projectB]],
  );
  assert.equal(organizations.rowCount, 0);
  assert.equal(projects.rowCount, 0);
});

test("tenant context limits reads to the active organization", async () => {
  await withTenantContext(orgA, userA, async (client) => {
    const organizations = await client.query(
      "SELECT id FROM organizations WHERE id = ANY($1::uuid[])",
      [[orgA, orgB]],
    );
    const projects = await client.query(
      "SELECT id FROM projects WHERE id = ANY($1::uuid[])",
      [[projectA, projectB]],
    );
    assert.deepEqual(organizations.rows.map((row) => row.id), [orgA]);
    assert.deepEqual(projects.rows.map((row) => row.id), [projectA]);
  });
});

test("user context alone discovers only the user's own memberships", async () => {
  await withTenantContext(null, userA, async (client) => {
    const memberships = await client.query(
      "SELECT organization_id FROM organization_memberships WHERE user_id = $1",
      [userA],
    );
    assert.deepEqual(memberships.rows.map((row) => row.organization_id), [orgA]);
  });
});

test("cross-tenant writes are rejected or affect no rows under RLS", async () => {
  await assert.rejects(
    withTenantContext(orgA, userA, (client) =>
      client.query(
        "INSERT INTO projects(organization_id,created_by,name) VALUES ($1,$2,'Cross tenant')",
        [orgB, userA],
      ),
    ),
    /row-level security/i,
  );

  await withTenantContext(orgA, userA, async (client) => {
    const updated = await client.query("UPDATE projects SET name = 'Tampered' WHERE id = $1", [projectB]);
    const deleted = await client.query("DELETE FROM projects WHERE id = $1", [projectB]);
    assert.equal(updated.rowCount, 0);
    assert.equal(deleted.rowCount, 0);
  });

  const survivor = await adminPool.query<{ name: string }>("SELECT name FROM projects WHERE id = $1", [projectB]);
  assert.equal(survivor.rows[0]?.name, "Project B");
});
