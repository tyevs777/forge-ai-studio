import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSandboxPolicy,
  SandboxConfigurationError,
  SandboxProfileUnavailableError,
} from "../src/server/sandboxes/sandbox-policy";

test("sandbox policy selects only the configured Docker standard profile", () => {
  const previous = process.env.SANDBOX_DOCKER_IMAGE;
  process.env.SANDBOX_DOCKER_IMAGE = "forge-sandbox:debian13-base-v1";
  try {
    const policy = getSandboxPolicy("standard");
    assert.equal(policy.provider, "docker");
    assert.equal(policy.imageRef, "forge-sandbox:debian13-base-v1");
    assert.equal(policy.limits.maxProcesses, 64);
  } finally {
    if (previous === undefined) delete process.env.SANDBOX_DOCKER_IMAGE;
    else process.env.SANDBOX_DOCKER_IMAGE = previous;
  }
});

test("sandbox policy fails closed for unsupported profiles and mutable latest images", () => {
  assert.throws(() => getSandboxPolicy("isolated"), SandboxProfileUnavailableError);
  const previous = process.env.SANDBOX_DOCKER_IMAGE;
  process.env.SANDBOX_DOCKER_IMAGE = "forge-sandbox:latest";
  try {
    assert.throws(() => getSandboxPolicy("standard"), SandboxConfigurationError);
  } finally {
    if (previous === undefined) delete process.env.SANDBOX_DOCKER_IMAGE;
    else process.env.SANDBOX_DOCKER_IMAGE = previous;
  }
});
