import assert from "node:assert/strict";
import { test } from "node:test";
import { assertSandboxTransition, InvalidSandboxTransitionError, transitionSandboxState } from "../src/server/sandboxes/sandbox-lifecycle";

test("sandbox lifecycle accepts the supported create, stop, restart, and destroy paths", () => {
  assert.equal(transitionSandboxState("pending", "creating"), "creating");
  assert.equal(transitionSandboxState("creating", "running"), "running");
  assert.equal(transitionSandboxState("running", "stopping"), "stopping");
  assert.equal(transitionSandboxState("stopping", "running"), "running");
  assert.equal(transitionSandboxState("stopped", "creating"), "creating");
  assert.equal(transitionSandboxState("destroying", "destroyed"), "destroyed");
});

test("sandbox lifecycle rejects starting or resurrecting a destroyed sandbox", () => {
  assert.throws(() => assertSandboxTransition("pending", "running"), InvalidSandboxTransitionError);
  assert.throws(() => assertSandboxTransition("destroyed", "creating"), InvalidSandboxTransitionError);
});
