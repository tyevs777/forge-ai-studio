import type { SandboxState } from "./sandbox-schema";

const transitions: Record<SandboxState, ReadonlySet<SandboxState>> = {
  pending: new Set(["creating", "failed", "destroying"]),
  creating: new Set(["running", "failed", "destroying"]),
  running: new Set(["stopping", "expired", "failed", "destroying"]),
  stopping: new Set(["stopped", "running", "failed", "destroying"]),
  stopped: new Set(["creating", "expired", "destroying"]),
  failed: new Set(["creating", "destroying"]),
  expired: new Set(["destroying"]),
  destroying: new Set(["destroyed", "failed"]),
  destroyed: new Set(),
};

export class InvalidSandboxTransitionError extends Error {
  constructor(from: SandboxState, to: SandboxState) {
    super(`Sandbox lifecycle transition is invalid: ${from} -> ${to}.`);
    this.name = "InvalidSandboxTransitionError";
  }
}

export function assertSandboxTransition(from: SandboxState, to: SandboxState): void {
  if (!transitions[from].has(to)) throw new InvalidSandboxTransitionError(from, to);
}

export function transitionSandboxState(from: SandboxState, to: SandboxState): SandboxState {
  assertSandboxTransition(from, to);
  return to;
}
