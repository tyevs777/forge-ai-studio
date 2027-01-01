# Sandbox Architecture

Updated: 2027-01-01. This document describes the implemented Milestone 1 slice, not the full production target.

## Planes and request flow

The Next.js control plane authenticates the user, checks `project:update` within the organization, validates the requested logical profile, and writes the tenant-scoped sandbox record and operation in one PostgreSQL transaction. It enqueues only a fixed `sandbox.operation` workflow kind; the job payload contains operation, organization, and actor IDs, never a customer command or a Docker command line. Authorization is checked both when the operation is accepted and immediately before the worker accesses tenant data.

Run the local execution process separately with `npm run worker:sandboxes`. It claims only sandbox workflow jobs, rechecks `project:update`, validates the queued actor/organization binding under tenant RLS, and calls the selected provider. If membership has been revoked, it fails the operation without executing it. `npm run worker:workflows` continues to run only the existing fixed repository health/verification handlers. Keep the Docker daemon accessible only to the sandbox worker; never mount its socket or worker credentials into a sandbox container.

## Persistence and API

- Migration `0009_sandbox_records.sql` adds `sandboxes` and `sandbox_operations`, project/organization-consistent foreign keys, tenant RLS, lifecycle constraints, and tenant-scoped idempotency.
- Sandbox records keep a logical profile, server-selected provider/image/resource limits, lifecycle status, expiration timestamp, and provider reference. Operations track queued/running/completed state. Execute commands and bounded output are retained only in tenant-RLS-protected operation rows; command text is not emitted in audit events or worker logs.
- API routes live under `/api/projects/{projectId}/sandboxes`. Create and mutating actions require an `Idempotency-Key`; execution is asynchronous and its operation result is polled under the sandbox's `operations/{operationId}` route.
- Sandbox GET returns the recorded lifecycle state. Metrics and preview routes authenticate and authorize the request but return 501 until their collectors/gateway are implemented; no sandbox port is exposed.

## Provider selection and local Docker

Provider selection is server-owned. Only `standard` currently maps to Docker. `isolated` and `high-security` are reserved for the Kata integration; `wasm` is reserved for Wasmtime. Unsupported profiles fail closed with 503. Configure `SANDBOX_DOCKER_IMAGE` to a non-`latest` image reference that includes an unprivileged UID 1000 account and writable `/workspace`.

The Docker provider creates containers with no network, CPU/memory/PID limits, read-only root filesystem, a constrained temporary filesystem, all Linux capabilities dropped, `no-new-privileges`, and an isolated named workspace volume. It executes commands only in the container through `/usr/bin/timeout`, with execution and output limits. Destroy removes the container but intentionally does not delete the named workspace volume; project-file synchronization, volume retention/cleanup, and storage quotas are later work.

## Not implemented or verified

There is no Kata provider, worker registration/health/scheduling, authenticated remote worker protocol, persistent workspace sync with Forge project files, authenticated preview gateway, network egress policy, sandbox expiration sweeper, or production worker deployment. The authenticated metrics API reads live Docker stats. The Docker provider integration passed locally against Debian 13 Slim digest `sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979`; PostgreSQL 17 migrations and integration tests passed in a disposable database. No Debian 13/KVM/Kata execution has been tested. Docker is not a production security boundary for hostile customer workloads.
