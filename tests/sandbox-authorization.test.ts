import assert from "node:assert/strict";
import { test } from "node:test";
import { beginAuthorizedTenantContext } from "../src/server/auth/authorization";

const userId = "6a4ff62a-222b-4000-8000-000000000001";
const organizationId = "6a4ff62a-222b-4000-8000-000000000002";

function fakeClient(member: boolean) {
  const statements: string[] = [];
  return {
    statements,
    client: {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes("FROM organization_memberships")) {
          return {
            rows: member ? [{ organization_id: organizationId, user_id: userId, role: "member" }] : [],
          };
        }
        return { rows: [] };
      },
    } as never,
  };
}

test("authorized tenant context validates membership before enabling the organization context", async () => {
  const { client, statements } = fakeClient(true);
  await beginAuthorizedTenantContext(client, userId, organizationId, "project:update");
  assert.equal(statements.length, 3);
  assert.match(statements[1], /FROM organization_memberships/);
  assert.match(statements[2], /app.current_organization_id/);
});

test("authorized tenant context does not set organization context for a non-member", async () => {
  const { client, statements } = fakeClient(false);
  await assert.rejects(
    () => beginAuthorizedTenantContext(client, userId, organizationId, "project:read"),
    /Forbidden/,
  );
  assert.equal(statements.length, 2);
  assert.ok(!statements.some((sql) => sql.includes("app.current_organization_id")));
});
