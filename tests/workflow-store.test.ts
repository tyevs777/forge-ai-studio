import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimWorkflowJob,
  completeWorkflowJob,
  enqueueWorkflowJob,
  failWorkflowJob,
  heartbeatWorkflowJob,
  recoverAbandonedWorkflowJobs,
  type WorkflowJob,
} from "../src/server/workflows/workflow-store";

function fakeDb(
  handler: (sql: string, values?: unknown[]) => { rows?: WorkflowJob[]; rowCount?: number | null },
) {
  return {
    query: async (sql: string, values?: unknown[]) => handler(sql, values),
  } as never;
}

const job: WorkflowJob = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "repository.health",
  payload: { repository: "tyevs777/forge-ai-studio" },
  status: "queued",
  priority: 0,
  run_at: new Date(),
  attempts: 0,
  max_attempts: 5,
  idempotency_key: null,
  locked_at: null,
  heartbeat_at: null,
  lease_expires_at: null,
  locked_by: null,
  last_error: null,
  created_at: new Date(),
  updated_at: new Date(),
  completed_at: null,
};

test("enqueue validates the payload before issuing SQL", async () => {
  let called = false;
  const db = fakeDb(() => {
    called = true;
    return {};
  });
  await assert.rejects(
    () => enqueueWorkflowJob(db, { kind: "bad kind" }),
    /kind is invalid/,
  );
  await assert.rejects(
    () => enqueueWorkflowJob(db, { kind: "agent.run", payload: { data: "x".repeat(65_537) } }),
    /64 KiB limit/,
  );
  assert.equal(called, false);
});

test("enqueue returns a matching existing idempotent job", async () => {
  let calls = 0;
  const db = fakeDb((sql) => {
    calls += 1;
    if (calls === 1) {
      assert.match(sql, /ON CONFLICT \(idempotency_key\) DO NOTHING/);
      return { rows: [] };
    }
    assert.match(sql, /payload = \$3::jsonb/);
    return { rows: [{ ...job, idempotency_key: "daily-health:2026-12-31" }] };
  });
  const result = await enqueueWorkflowJob(db, {
    kind: "repository.health",
    payload: { repository: "tyevs777/forge-ai-studio" },
    idempotencyKey: "daily-health:2026-12-31",
  });
  assert.equal(result.id, job.id);
  assert.equal(calls, 2);
});

test("claim atomically leases a ready job using SKIP LOCKED", async () => {
  const db = fakeDb((sql, values) => {
    assert.match(sql, /FOR UPDATE SKIP LOCKED/);
    assert.match(sql, /lease_expires_at = now\(\) \+ make_interval/);
    assert.deepEqual(values, ["worker-1", 90, null]);
    return { rows: [{ ...job, status: "running", locked_by: "worker-1" }] };
  });
  const result = await claimWorkflowJob(db, "worker-1", 90);
  assert.equal(result?.status, "running");
  assert.equal(result?.locked_by, "worker-1");
});

test("heartbeat and completion report when a worker has lost its lease", async () => {
  const db = fakeDb((_sql) => ({ rowCount: 0 }));
  assert.equal(await heartbeatWorkflowJob(db, job.id, "worker-1"), false);
  assert.equal(await completeWorkflowJob(db, job.id, "worker-1"), false);
});

test("failure schedules bounded exponential retry and caps stored error text", async () => {
  const db = fakeDb((sql, values) => {
    assert.match(sql, /attempts < max_attempts/);
    assert.match(sql, /2 \^ LEAST/);
    assert.equal((values?.[3] as string).length, 2000);
    return { rowCount: 1 };
  });
  assert.equal(await failWorkflowJob(db, job.id, "worker-1", "e".repeat(3000)), true);
});

test("recovery expires worker leases and terminally fails exhausted jobs", async () => {
  const db = fakeDb((sql) => {
    assert.match(sql, /lease_expires_at < now\(\)/);
    assert.match(sql, /Worker lease expired after maximum attempts/);
    return { rowCount: 3 };
  });
  assert.equal(await recoverAbandonedWorkflowJobs(db), 3);
});

test("claim restricts work to registered job kinds", async () => {
  const db = fakeDb((sql, values) => {
    assert.match(sql, /kind = ANY\(\$3::text\[\]\)/);
    assert.deepEqual(values, ["worker-1", 60, ["repository.health"]]);
    return { rows: [] };
  });
  assert.equal(
    await claimWorkflowJob(db, "worker-1", 60, ["repository.health"]),
    null,
  );
});

test("claim does not query when no handlers are registered", async () => {
  let called = false;
  const db = fakeDb(() => {
    called = true;
    return { rows: [] };
  });
  assert.equal(await claimWorkflowJob(db, "worker-1", 60, []), null);
  assert.equal(called, false);
});
