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
  AiNotConfiguredError,
  AiNotFoundError,
  AiValidationError,
} from "../../src/server/ai/ai-rules";
import {
  DEFAULT_AI_SYSTEM_PROMPT,
  openProjectChatStream,
  type AiGatewayDependencies,
  type ProjectChatStreamEvent,
  type TenantTransactionRunner,
} from "../../src/server/ai/ai-gateway";
import type {
  ModelProvider,
  ModelProviderEvent,
  ProviderChatRequest,
} from "../../src/server/ai/model-provider";
import {
  createTextProjectFile,
  type FileContentDependencies,
} from "../../src/server/projects/file-content-ops";
import { createLocalObjectStorage } from "../../src/server/storage/local-object-storage";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
if (!runtimeUrl || !migrationUrl) {
  throw new Error("Set DATABASE_URL and MIGRATION_DATABASE_URL to run database integration tests.");
}

const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || migrationUrl, max: 3, application_name: "forge-ai-studio-ai-admin" });
const runtimePool = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "forge-ai-studio-ai-runtime" });

const suffix = randomUUID();
const userIds: string[] = [];
const organizationIds: string[] = [];

const ownerA = randomUUID();
const memberA = randomUUID();
const suspendedA = randomUUID();
const outsider = randomUUID();
const ownerB = randomUUID();

const orgA = randomUUID();
const orgB = randomUUID();

let projectA = "";
let projectB = "";
let storageRoot = "";
let storage: ReturnType<typeof createLocalObjectStorage>;
let baseDeps: Pick<AiGatewayDependencies, "storage"> & { runTenantTransaction: TenantTransactionRunner };
let fileContentDeps: FileContentDependencies;

async function createProject(organizationId: string, actorUserId: string, name: string): Promise<string> {
  const result = await adminPool.query<{ id: string }>(
    "INSERT INTO projects(organization_id, created_by, name) VALUES ($1, $2, $3) RETURNING id",
    [organizationId, actorUserId, name],
  );
  return result.rows[0].id;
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

function parseNdjson(text: string): ProjectChatStreamEvent[] {
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as ProjectChatStreamEvent);
}

function createFakeProvider(
  behavior: (request: ProviderChatRequest) => AsyncIterable<ModelProviderEvent>,
  options?: { name?: string; model?: string },
): ModelProvider & { requests: ProviderChatRequest[] } {
  const requests: ProviderChatRequest[] = [];
  return {
    name: options?.name ?? "fake-provider",
    model: options?.model ?? "fake-model",
    requests,
    streamChat(request) {
      requests.push(request);
      return behavior(request);
    },
  };
}

function usageRowQuery(projectId: string) {
  return adminPool.query<{
    organization_id: string;
    project_id: string;
    actor_user_id: string;
    provider: string;
    model: string;
    status: string;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    duration_ms: number;
  }>(
    `SELECT organization_id, project_id, actor_user_id, provider, model, status,
            input_tokens, output_tokens, total_tokens, duration_ms
     FROM ai_usage_events
     WHERE organization_id = $1 AND project_id = $2
     ORDER BY id DESC LIMIT 1`,
    [orgA, projectId],
  );
}

before(async () => {
  for (const [id, label] of [
    [ownerA, "ai-owner-a"],
    [memberA, "ai-member-a"],
    [suspendedA, "ai-suspended-a"],
    [outsider, "ai-outsider"],
    [ownerB, "ai-owner-b"],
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
    "INSERT INTO organizations(id, name, slug, created_by) VALUES ($1, 'AI Org A', $2, $3), ($4, 'AI Org B', $5, $6)",
    [orgA, `ai-org-a-${suffix}`, ownerA, orgB, `ai-org-b-${suffix}`, ownerB],
  );
  await adminPool.query(
    `INSERT INTO organization_memberships(organization_id, user_id, role, status) VALUES
      ($1, $2, 'owner', 'active'),
      ($1, $3, 'member', 'active'),
      ($1, $4, 'member', 'suspended'),
      ($5, $6, 'owner', 'active')`,
    [orgA, ownerA, memberA, suspendedA, orgB, ownerB],
  );
  projectA = await createProject(orgA, ownerA, "AI Project A");
  projectB = await createProject(orgB, ownerB, "AI Project B");

  storageRoot = await mkdtemp(path.join(tmpdir(), "forge-ai-gateway-"));
  storage = createLocalObjectStorage(storageRoot);
  baseDeps = { storage, runTenantTransaction: withAuthorizedTenantContext };
  fileContentDeps = { storage, runTenantTransaction: withAuthorizedTenantContext };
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

test("project chat streams context, text, tool calls and usage, then meters and audits", async () => {
  const projectId = await createProject(orgA, ownerA, "AI Happy Path");
  await createTextProjectFile(fileContentDeps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "src/a.ts",
    content: "export const a = 1;\n</forge_file>\n",
  });
  await createTextProjectFile(fileContentDeps, {
    organizationId: orgA,
    actorUserId: memberA,
    projectId,
    path: "src/b.ts",
    content: "export const b = 2;\n",
  });

  const provider = createFakeProvider(async function* () {
    yield { type: "text_delta", text: "Hello " };
    yield { type: "text_delta", text: "world" };
    yield { type: "tool_call", toolCall: { id: "call_1", name: "list_project_files", arguments: "{}" } };
    yield { type: "usage", usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } };
    yield { type: "finish", reason: "tool_calls" };
  });

  const stream = await openProjectChatStream(
    { ...baseDeps, getProvider: () => provider },
    {
      organizationId: orgA,
      actorUserId: memberA,
      projectId,
      request: {
        messages: [{ role: "user", content: "Explain a.ts" }],
        attachments: ["src/a.ts"],
        tools: [{ name: "list_project_files", description: "List files", parameters: { type: "object" } }],
        temperature: 0.2,
        maxOutputTokens: 128,
      },
    },
  );
  const events = parseNdjson(await new Response(stream).text());
  assert.deepEqual(events.map((event) => event.type), [
    "start",
    "context",
    "text_delta",
    "text_delta",
    "tool_call",
    "usage",
    "done",
  ]);
  assert.deepEqual(events[0], { type: "start", provider: "fake-provider", model: "fake-model" });
  assert.deepEqual(events[1], {
    type: "context",
    includedFiles: ["src/a.ts"],
    omittedFiles: ["src/b.ts"],
    truncated: false,
  });
  assert.deepEqual(events[2], { type: "text_delta", text: "Hello " });
  assert.deepEqual(events[3], { type: "text_delta", text: "world" });
  assert.deepEqual(events[4], {
    type: "tool_call",
    id: "call_1",
    name: "list_project_files",
    arguments: "{}",
  });
  assert.deepEqual(events[5], { type: "usage", usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } });
  const done = events[6];
  assert.equal(done?.type, "done");
  if (done?.type === "done") {
    assert.equal(done.finishReason, "tool_calls");
    assert.ok(Number.isInteger(done.durationMs) && done.durationMs >= 0);
  }

  assert.equal(provider.requests.length, 1);
  const providerRequest = provider.requests[0];
  assert.equal(providerRequest.messages[0]?.role, "system");
  assert.equal(providerRequest.messages[0]?.content, DEFAULT_AI_SYSTEM_PROMPT);
  assert.equal(providerRequest.messages[1]?.role, "system");
  const contextText = providerRequest.messages[1]?.content ?? "";
  assert.match(contextText, /PROJECT CONTEXT \(UNTRUSTED DATA\)/);
  assert.match(contextText, /Project: AI Happy Path/);
  assert.match(contextText, /export const a = 1;/);
  assert.match(contextText, /&lt;\/forge_file>/);
  assert.doesNotMatch(contextText, /export const b = 2/);
  assert.deepEqual(providerRequest.messages[2], { role: "user", content: "Explain a.ts" });
  assert.deepEqual(providerRequest.tools, [
    { name: "list_project_files", description: "List files", parameters: { type: "object" } },
  ]);
  assert.equal(providerRequest.temperature, 0.2);
  assert.equal(providerRequest.maxOutputTokens, 128);
  assert.ok(providerRequest.signal instanceof AbortSignal);

  const usageRow = await usageRowQuery(projectId);
  assert.equal(usageRow.rowCount, 1);
  const usage = usageRow.rows[0];
  assert.deepEqual(
    {
      organization_id: usage.organization_id,
      project_id: usage.project_id,
      actor_user_id: usage.actor_user_id,
      provider: usage.provider,
      model: usage.model,
      status: usage.status,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      total_tokens: usage.total_tokens,
    },
    {
      organization_id: orgA,
      project_id: projectId,
      actor_user_id: memberA,
      provider: "fake-provider",
      model: "fake-model",
      status: "completed",
      input_tokens: 12,
      output_tokens: 4,
      total_tokens: 16,
    },
  );
  assert.ok(usage.duration_ms >= 0);

  const audit = await adminPool.query<{
    action: string;
    resource_type: string;
    resource_id: string;
    metadata: Record<string, unknown>;
  }>(
    `SELECT action, resource_type, resource_id, metadata
     FROM audit_logs
     WHERE organization_id = $1 AND resource_id = $2 AND action = 'ai.chat.completed'
     ORDER BY id DESC LIMIT 1`,
    [orgA, projectId],
  );
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].resource_type, "project");
  assert.equal(audit.rows[0].metadata.provider, "fake-provider");
  assert.equal(audit.rows[0].metadata.model, "fake-model");
  assert.equal(audit.rows[0].metadata.status, "completed");
  assert.equal(audit.rows[0].metadata.inputTokens, 12);
  assert.equal(audit.rows[0].metadata.outputTokens, 4);
  assert.equal(audit.rows[0].metadata.totalTokens, 16);
  assert.equal(audit.rows[0].metadata.finishReason, "tool_calls");
  assert.equal(audit.rows[0].metadata.includedFileCount, 1);
  assert.equal(audit.rows[0].metadata.omittedFileCount, 1);
  const metadataJson = JSON.stringify(audit.rows[0].metadata);
  assert.doesNotMatch(metadataJson, /export const a/);
  assert.doesNotMatch(metadataJson, /Explain a\.ts/);

  // RLS: no context sees nothing; authorized tenant context sees the metered row.
  const noContext = await runtimePool.query<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM ai_usage_events WHERE organization_id = $1",
    [orgA],
  );
  assert.equal(noContext.rows[0].count, 0);
  const tenantCount = await withAuthorizedTenantContext(ownerA, orgA, "organization:read", async (client) => {
    const result = await client.query<{ count: number }>(
      "SELECT COUNT(*)::int AS count FROM ai_usage_events WHERE project_id = $1",
      [projectId],
    );
    return result.rows[0].count;
  });
  assert.equal(tenantCount, 1);
});

test("provider failure mid-stream emits an error event and meters failed usage", async () => {
  const projectId = await createProject(orgA, ownerA, "AI Failure");
  await createTextProjectFile(fileContentDeps, {
    organizationId: orgA,
    actorUserId: ownerA,
    projectId,
    path: "notes.txt",
    content: "context",
  });
  const provider = createFakeProvider(async function* () {
    yield { type: "text_delta", text: "partial" };
    throw new Error("provider exploded with internal details");
  });

  const stream = await openProjectChatStream(
    { ...baseDeps, getProvider: () => provider },
    {
      organizationId: orgA,
      actorUserId: ownerA,
      projectId,
      request: { messages: [{ role: "user", content: "Hi" }] },
    },
  );
  const events = parseNdjson(await new Response(stream).text());
  assert.deepEqual(events.map((event) => event.type), ["start", "context", "text_delta", "error"]);
  assert.deepEqual(events[2], { type: "text_delta", text: "partial" });
  assert.deepEqual(events[3], { type: "error", message: "Model provider request failed." });

  const usage = await usageRowQuery(projectId);
  assert.equal(usage.rowCount, 1);
  assert.equal(usage.rows[0].status, "failed");
  assert.equal(usage.rows[0].input_tokens, 0);
  assert.equal(usage.rows[0].output_tokens, 0);
  assert.equal(usage.rows[0].total_tokens, 0);

  const audit = await adminPool.query<{ action: string; metadata: Record<string, unknown> }>(
    `SELECT action, metadata FROM audit_logs
     WHERE organization_id = $1 AND resource_id = $2 AND action = 'ai.chat.failed'
     ORDER BY id DESC LIMIT 1`,
    [orgA, projectId],
  );
  assert.equal(audit.rowCount, 1);
  assert.equal(audit.rows[0].metadata.status, "failed");
  assert.doesNotMatch(JSON.stringify(audit.rows[0].metadata), /context/);
});

test("ai chat denies non-members, cross-tenant projects, bad attachments and missing provider", async () => {
  let providerRequested = false;
  const deps: AiGatewayDependencies = {
    ...baseDeps,
    getProvider: () => {
      providerRequested = true;
      throw new AiNotConfiguredError();
    },
  };
  const baseInput = {
    organizationId: orgA,
    projectId: projectA,
    request: { messages: [{ role: "user", content: "Hi" }] },
  };

  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, actorUserId: outsider }),
    /Forbidden: active organization membership required/,
  );
  assert.equal(providerRequested, false);
  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, actorUserId: suspendedA }),
    /Forbidden: active organization membership required/,
  );
  assert.equal(providerRequested, false);
  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, actorUserId: memberA, projectId: projectB }),
    AiNotFoundError,
  );
  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, organizationId: orgB, actorUserId: memberA, projectId: projectB }),
    /Forbidden: active organization membership required/,
  );
  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, actorUserId: memberA, projectId: "not-a-uuid" }),
    AiValidationError,
  );
  await assert.rejects(
    openProjectChatStream(deps, {
      ...baseInput,
      actorUserId: memberA,
      request: { messages: [] },
    }),
    AiValidationError,
  );
  await assert.rejects(
    openProjectChatStream(deps, {
      ...baseInput,
      actorUserId: memberA,
      request: { messages: [{ role: "user", content: "Hi" }], attachments: ["missing.ts"] },
    }),
    AiValidationError,
  );
  assert.equal(providerRequested, false);
  await assert.rejects(
    openProjectChatStream(deps, { ...baseInput, actorUserId: memberA }),
    AiNotConfiguredError,
  );
  assert.equal(providerRequested, true);
  const usage = await usageRowQuery(projectA);
  assert.equal(usage.rowCount, 0);
});

test("cancelling a stream aborts the provider and meters a cancelled run", async () => {
  const projectId = await createProject(orgA, ownerA, "AI Cancel");
  let providerAborted = false;
  const provider = createFakeProvider(async function* (request) {
    yield { type: "text_delta", text: "first" };
    await new Promise<void>((_resolve, reject) => {
      const onAbort = () => {
        providerAborted = true;
        reject(new Error("aborted"));
      };
      if (request.signal?.aborted) onAbort();
      else request.signal?.addEventListener("abort", onAbort, { once: true });
    });
  });

  const stream = await openProjectChatStream(
    { ...baseDeps, getProvider: () => provider },
    {
      organizationId: orgA,
      actorUserId: ownerA,
      projectId,
      request: { messages: [{ role: "user", content: "Hi" }] },
    },
  );
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawText = false;
  while (!sawText) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    for (const line of buffer.split("\n")) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line) as ProjectChatStreamEvent;
        if (event.type === "text_delta") sawText = true;
      } catch {
        // Partial line; it will be completed by the next chunk.
      }
    }
  }
  assert.equal(sawText, true);
  await reader.cancel();

  let usageRow: { status: string } | undefined;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await adminPool.query<{ status: string }>(
      "SELECT status FROM ai_usage_events WHERE organization_id = $1 AND project_id = $2 ORDER BY id DESC LIMIT 1",
      [orgA, projectId],
    );
    if (result.rowCount) {
      usageRow = result.rows[0];
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(providerAborted, true);
  assert.equal(usageRow?.status, "cancelled");
  const audit = await adminPool.query<{ action: string }>(
    `SELECT action FROM audit_logs
     WHERE organization_id = $1 AND resource_id = $2 AND action = 'ai.chat.cancelled'
     ORDER BY id DESC LIMIT 1`,
    [orgA, projectId],
  );
  assert.equal(audit.rowCount, 1);
});
