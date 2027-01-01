import assert from "node:assert/strict";
import { test } from "node:test";
import { DockerSandboxProvider } from "../src/server/sandboxes/docker-sandbox-provider";

const sandboxId = "6a4ff62a-222b-4000-8000-000000000001";

test("Docker provider creates constrained containers with an isolated persistent workspace", async () => {
  const calls: string[][] = [];
  const provider = new DockerSandboxProvider({
    command: async (args) => {
      calls.push(args);
      return { stdout: "", stderr: "" };
    },
  });

  await provider.create({
    sandboxId,
    imageRef: "forge-sandbox:debian13-base-v1",
    limits: {
      cpuCores: 1,
      memoryMiB: 512,
      maxProcesses: 64,
      executionTimeoutSeconds: 30,
      maxOutputBytes: 32_768,
    },
  });

  const args = calls[0];
  assert.equal(args[0], "create");
  assert.ok(args.includes("--network") && args[args.indexOf("--network") + 1] === "none");
  assert.ok(args.includes("--read-only"));
  assert.ok(args.includes("--cap-drop") && args[args.indexOf("--cap-drop") + 1] === "ALL");
  assert.ok(args.some((value) => value.includes(`source=forge-workspace-${sandboxId}`)));
  assert.ok(!args.includes("/var/run/docker.sock"));
});

test("Docker provider passes commands as a single in-container argument and bounds output", async () => {
  let execArgs: string[] = [];
  const provider = new DockerSandboxProvider({
    command: async (args) => {
      execArgs = args;
      return { stdout: "o".repeat(1_500), stderr: "e".repeat(1_500) };
    },
  });
  const command = "printf safe; echo 'not host shell'";
  const result = await provider.execute(sandboxId, command, {
    timeoutSeconds: 10,
    outputBytes: 1_024,
  });

  assert.equal(execArgs[0], "exec");
  assert.equal(execArgs[execArgs.length - 1], command);
  assert.equal(Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr), 1_024);
  assert.equal(result.truncated, true);
});

test("Docker provider reports the missing authenticated preview gateway instead of exposing a port", async () => {
  const provider = new DockerSandboxProvider({ command: async () => ({ stdout: "", stderr: "" }) });
  await assert.rejects(() => provider.getPreviewUrl(sandboxId, 3000), /preview gateway is not configured/i);
});

test("Docker provider does not treat an unavailable daemon as a missing container", async () => {
  const provider = new DockerSandboxProvider({
    command: async () => {
      throw new Error("Docker daemon is unavailable.");
    },
  });
  await assert.rejects(() => provider.stop(sandboxId), /Docker daemon is unavailable/);
});
