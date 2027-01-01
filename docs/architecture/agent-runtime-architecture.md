# Agent Runtime Architecture

Updated: 2027-01-01. The runtime described here is a target boundary, not an implemented service.

## Separation of responsibilities

- **Template definition**: validated, immutable version metadata describing an OCI environment and declared compatibility.
- **OCI image**: reproducible, scanned, digest-addressed operating environment.
- **Agent runtime**: provider-neutral process adapter that loads an agent definition, enforces a server-owned tool allowlist, and reports readiness/results.
- **Sandbox lifecycle**: provider-managed isolated process/container or VM lifecycle.
- **Project workspace**: durable tenant/project storage mounted into the sandbox; independent of the runtime filesystem.
- **Control plane**: authenticates, authorizes, schedules, persists policy, and returns results. It must not execute tenant commands or agent code.

The existing `src/server/agents/` module stores prompt/tool definitions; the streaming AI gateway has no server-side tool execution loop. `agent.enabled` in a template definition is metadata only. It does not launch a process.

## Intended runtime contract

An eventual adapter should expose bounded initialization/readiness, approved tool invocation, cancellation, artifact reporting, and shutdown. It must receive no long-lived platform credentials. Tool calls must be authorized against the current actor, organization, project, agent status, and server-side allowlist at execution time.

The worker should inject short-lived, narrowly scoped credentials only when required. Secrets must be redacted before output reaches operation records, logs, or artifacts. Runtime images must not bake credentials into layers.

## Provisioning sequence

Resolve a published template digest; enforce provider/resource/network policy server-side; mount the persistent project workspace; start the sandbox; launch the approved runtime initializer; await health/readiness with a deadline; then return a scoped connection/result handle. On failure, cancel the process, collect bounded diagnostics without secrets, transition lifecycle state, and reclaim temporary resources.

## Not implemented

No runtime adapter, AI tool execution loop, readiness protocol, credential injection, runtime logging/metrics, artifact store, or agent endpoint exists. Do not infer agent execution from an active definition or a valid template record.
