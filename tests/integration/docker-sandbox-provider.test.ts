import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import { DockerSandboxProvider } from "../../src/server/sandboxes/docker-sandbox-provider";

const execFileAsync = promisify(execFile);
const enabled = process.env.FORGE_DOCKER_INTEGRATION === "1";

test("Docker provider creates, executes, measures, stops, and destroys a sandbox", {
  skip: enabled ? false : "Set FORGE_DOCKER_INTEGRATION=1 with a running Docker daemon and SANDBOX_DOCKER_IMAGE.",
}, async () => {
  const sandboxId = randomUUID();
  const imageRef = process.env.SANDBOX_DOCKER_IMAGE;
  assert.ok(imageRef, "SANDBOX_DOCKER_IMAGE is required for the Docker integration test.");
  const provider = new DockerSandboxProvider();
  let created = false;
  try {
    await provider.create({
      sandboxId,
      imageRef,
      limits: {
        cpuCores: 1,
        memoryMiB: 512,
        maxProcesses: 64,
        executionTimeoutSeconds: 30,
        maxOutputBytes: 32_768,
      },
    });
    created = true;
    await provider.start(sandboxId);
    assert.equal((await provider.getStatus(sandboxId)).state, "running");
    const execution = await provider.execute(sandboxId, "printf forge-sandbox-ok", {
      timeoutSeconds: 10,
      outputBytes: 4_096,
    });
    assert.equal(execution.exitCode, 0);
    assert.equal(execution.stdout, "forge-sandbox-ok");
    const metrics = await provider.getMetrics(sandboxId);
    assert.ok(metrics.cpuPercent >= 0);
    assert.ok(metrics.memoryBytes >= 0);
    await provider.stop(sandboxId);
    assert.equal((await provider.getStatus(sandboxId)).state, "stopped");
  } finally {
    await provider.destroy(sandboxId);
    if (created) {
      await execFileAsync("docker", ["volume", "rm", "--force", `forge-workspace-${sandboxId}`], {
        windowsHide: true,
        timeout: 15_000,
      });
    }
  }
});
