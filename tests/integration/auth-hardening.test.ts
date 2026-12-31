import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { consumeRateLimit, deleteExpiredAuthRecords } from "../../src/server/db/rate-limit-store";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 2, application_name: "forge-ai-studio-auth-test-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 2, application_name: "forge-ai-studio-auth-test-runtime" });

const suffix = randomUUID();
const rateLimitKey = `test-rate-limit:${suffix}`;
const userId = randomUUID();

after(async () => {
  await adminPool.query("DELETE FROM auth_rate_limits WHERE key = $1", [rateLimitKey]);
  await adminPool.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
  await adminPool.query("DELETE FROM users WHERE id = $1", [userId]);
  await adminPool.end();
  await runtimePool.end();
});

test("rate limiter blocks attempts beyond the limit and resets after the window", async () => {
  const first = await consumeRateLimit(runtimePool, { key: rateLimitKey, limit: 2, windowSeconds: 900 });
  const second = await consumeRateLimit(runtimePool, { key: rateLimitKey, limit: 2, windowSeconds: 900 });
  const third = await consumeRateLimit(runtimePool, { key: rateLimitKey, limit: 2, windowSeconds: 900 });
  assert.deepEqual([first.allowed, second.allowed, third.allowed], [true, true, false]);
  assert.equal(second.remaining, 0);
  assert.ok(third.retryAfterSeconds > 0);

  await adminPool.query(
    "UPDATE auth_rate_limits SET window_start = now() - interval '16 minutes' WHERE key = $1",
    [rateLimitKey],
  );
  const afterWindow = await consumeRateLimit(runtimePool, { key: rateLimitKey, limit: 2, windowSeconds: 900 });
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 1);
});

test("cleanup removes expired and revoked sessions but keeps active sessions", async () => {
  await adminPool.query(
    "INSERT INTO users(id,email,display_name) VALUES ($1,$2,'Session Owner')",
    [userId, `sessions-${suffix}@example.test`],
  );
  const activeSession = randomUUID();
  const expiredSession = randomUUID();
  const revokedSession = randomUUID();
  await adminPool.query(
    `INSERT INTO auth_sessions(id,user_id,expires_at,revoked_at) VALUES
      ($1,$4,now() + interval '1 day',NULL),
      ($2,$4,now() - interval '1 minute',NULL),
      ($3,$4,now() + interval '1 day',now())`,
    [activeSession, expiredSession, revokedSession, userId],
  );

  const result = await deleteExpiredAuthRecords(runtimePool);
  assert.ok(result.sessionsDeleted >= 2);

  const remaining = await adminPool.query<{ id: string }>(
    "SELECT id FROM auth_sessions WHERE user_id = $1",
    [userId],
  );
  assert.deepEqual(remaining.rows.map((row) => row.id), [activeSession]);
});
