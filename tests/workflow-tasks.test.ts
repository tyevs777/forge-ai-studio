import assert from "node:assert/strict";
import { test } from "node:test";
import {
  enqueueRepositoryHealthCheck,
  enqueueRepositoryVerification,
} from "../src/server/workflows/workflow-tasks";

test("repository health task uses a fixed kind and empty payload", async () => {
  const db = {
    query: async (_sql: string, values?: unknown[]) => {
      assert.equal(values?.[0], "repository.health");
      assert.equal(values?.[1], "{}");
      return { rows: [{ id: "job-health" }] };
    },
  } as never;
  const job = await enqueueRepositoryHealthCheck(db);
  assert.equal(job.id, "job-health");
});

test("repository verification task only queues unique allowlisted checks", async () => {
  const db = {
    query: async (_sql: string, values?: unknown[]) => {
      assert.equal(values?.[0], "repository.verify");
      assert.deepEqual(JSON.parse(String(values?.[1])), { checks: ["lint", "test"] });
      return { rows: [{ id: "job-verify" }] };
    },
  } as never;
  const job = await enqueueRepositoryVerification(db, { checks: ["lint", "test"] });
  assert.equal(job.id, "job-verify");
});

test("repository verification rejects empty, duplicate, and unsupported checks before enqueue", async () => {
  let called = false;
  const db = {
    query: async () => {
      called = true;
      return { rows: [] };
    },
  } as never;
  await assert.rejects(() => enqueueRepositoryVerification(db, { checks: [] }), /At least one/);
  await assert.rejects(() => enqueueRepositoryVerification(db, { checks: ["lint", "lint"] }), /unique/);
  await assert.rejects(
    () => enqueueRepositoryVerification(db, { checks: ["deploy" as never] }),
    /unsupported check/,
  );
  assert.equal(called, false);
});
