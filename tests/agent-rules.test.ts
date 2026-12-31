import assert from "node:assert/strict";
import test from "node:test";
import {
  validateAgentModel,
  validateAgentName,
  validateAgentStatus,
  validateAgentSystemPrompt,
  validateAgentToolAllowlist,
  validateCreateAgentDefinition,
  validateUpdateAgentDefinition,
} from "../src/server/agents/agent-rules";
import { agentToolPermission, isKnownAgentTool, listAgentTools } from "../src/server/agents/tool-catalog";

test("tool catalog exposes a bounded server-owned tool list with permissions", () => {
  const tools = listAgentTools();
  assert.ok(tools.length >= 5);
  for (const tool of tools) {
    assert.equal(typeof tool.id, "string");
    assert.equal(typeof tool.description, "string");
    assert.ok(tool.permission.length > 0);
    assert.equal(agentToolPermission(tool.id), tool.permission);
  }
  assert.equal(isKnownAgentTool("project.read"), true);
  assert.equal(isKnownAgentTool("shell.exec"), false);
  assert.equal(isKnownAgentTool(undefined), false);
});

test("agent tool allowlists accept known unique tools and reject everything else", () => {
  assert.deepEqual(validateAgentToolAllowlist(["project.read", "ai.chat"]), ["project.read", "ai.chat"]);
  assert.deepEqual(validateAgentToolAllowlist([]), []);
  for (const value of [
    "shell.exec",
    ["project.read", "project.read"],
    ["project_file.write", "project_file.write"],
    Array.from({ length: 17 }, () => "project.read"),
    "project.read ",
    null,
    { tool: "project.read" },
  ]) {
    assert.throws(() => validateAgentToolAllowlist(value), /must|Unknown agent tool|at most/, JSON.stringify(value));
  }
});

test("agent field validation enforces bounds and rejects blank values", () => {
  assert.equal(validateAgentName("Docs Agent"), "Docs Agent");
  assert.throws(() => validateAgentName("   "));
  assert.throws(() => validateAgentName("a".repeat(121)));
  assert.equal(validateAgentSystemPrompt("You review files."), "You review files.");
  assert.throws(() => validateAgentSystemPrompt(""));
  assert.throws(() => validateAgentSystemPrompt("a".repeat(16_001)));
  assert.throws(() => validateAgentSystemPrompt("bad\u0000prompt"));
  assert.equal(validateAgentModel(null), null);
  assert.equal(validateAgentModel("gpt-5o"), "gpt-5o");
  assert.throws(() => validateAgentModel("m".repeat(201)));
});

test("agent status only allows draft, active and archived", () => {
  assert.equal(validateAgentStatus("draft"), "draft");
  assert.equal(validateAgentStatus("active"), "active");
  assert.equal(validateAgentStatus("archived"), "archived");
  for (const value of ["enabled", "", "DRAFT", null, 1]) {
    assert.throws(() => validateAgentStatus(value));
  }
});

test("create validation returns a normalized definition", () => {
  const parsed = validateCreateAgentDefinition({
    name: "Docs Agent",
    description: "Reviews documentation.",
    systemPrompt: "You review project documentation.",
    status: "active",
    toolAllowlist: ["project_file.read", "ai.chat"],
    model: "gpt-5o",
  });
  assert.deepEqual(parsed, {
    name: "Docs Agent",
    description: "Reviews documentation.",
    systemPrompt: "You review project documentation.",
    status: "active",
    toolAllowlist: ["project_file.read", "ai.chat"],
    model: "gpt-5o",
  });
  assert.throws(() =>
    validateCreateAgentDefinition({
      name: "Docs Agent",
      description: "",
      systemPrompt: "You review project documentation.",
      status: "draft",
      toolAllowlist: ["shell.exec"],
      model: null,
    }),
  );
});

test("update validation requires at least one field and validates each field", () => {
  assert.deepEqual(validateUpdateAgentDefinition({ status: "archived" }), { status: "archived" });
  assert.deepEqual(validateUpdateAgentDefinition({ model: null }), { model: null });
  assert.deepEqual(validateUpdateAgentDefinition({ toolAllowlist: [] }), { toolAllowlist: [] });
  assert.throws(() => validateUpdateAgentDefinition({}), /At least one/);
  assert.throws(() => validateUpdateAgentDefinition({ name: " " }), /blank/);
  assert.throws(() => validateUpdateAgentDefinition({ status: "live" }), /status/);
  assert.throws(() => validateUpdateAgentDefinition({ toolAllowlist: ["terminal.run"] }), /Unknown agent tool/);
});
