# Sandbox Infrastructure Repository Audit

Audit date: 2027-01-01
Repository: `tyevs777/forge-ai-studio`
Scope: repository architecture and the integration points for Sandbox Milestone 1. No application behavior was changed as part of the audit.

## Existing architecture

Forge is a Next.js 16.5.3 / React 19.3 / TypeScript App Router modular monolith. PostgreSQL persists identity, organizations, projects, file metadata, audit events, AI usage, agent definitions, and durable workflow jobs. Auth.js credentials authentication uses internal user IDs and revocable sessions. Organization membership and role authorization are enforced in server code and PostgreSQL row-level security.

The project API and services are tenant-aware. Project source file bodies use the object-storage adapter (`OBJECT_STORAGE_DIR`, default `.data/object-storage`); the workspace drafts in the UI are browser-local and are not server persistence. Code Studio has an editor, file explorer, static starter, review-gated app-change proposals, and a provider-neutral AI streaming route, but no execution loop. Terminal, preview, and Git integration are explicitly blocked on the sandbox track.

There is a PostgreSQL-backed durable workflow queue (`0008_durable_workflow_jobs.sql`, `src/server/workflows/`) with idempotent enqueue, priority ordering, leased claims, heartbeats, retries, and recovery. Its standalone worker runs fixed repository health/CI commands. It is not a sandbox execution plane and must not be extended to accept arbitrary command payloads.

## Relevant files and existing functionality

| Area | Existing files | Reusable behavior |
|---|---|---|
| Application and conventions | `AGENTS.md`, `README.md`, `package.json`, `.github/workflows/ci.yml` | TypeScript-first modular monolith; lint, typecheck, unit, integration, and build scripts; Node 22 CI conventions. |
| Authentication and tenant authorization | `auth.ts`, `src/server/auth/provider.ts`, `src/server/auth/authorization.ts`, `src/server/auth/tenant-authorization.ts`, `src/server/db/tenant-transaction.ts` | Authenticated principal resolution, membership/role checks, and membership validation in the same transaction that sets RLS context. |
| Project and file APIs | `src/app/api/projects/**`, `src/server/projects/**`, `src/server/storage/**` | Zod validation, project-scoped routes, tenant-authorized stores, file metadata, optimistic concurrency, object-backed content. |
| Persistence and audit | `migrations/0001_identity_tenancy_projects.sql` through `0008_durable_workflow_jobs.sql`, `scripts/db/migrate.ts`, `src/server/audit/audit-store.ts` | Versioned/checksummed SQL migrations, forced RLS for tenant data, database audit records. Applied migrations must not be edited. |
| Workflow jobs | `src/server/workflows/workflow-store.ts`, `workflow-tasks.ts`, `worker.ts` | Durable control-plane job coordination and a separately runnable process; domain handlers must reauthorize before tenant data access. |
| Existing sandbox foundations | `sandbox/host-manager/**`, `docs/sandbox/**` | Rust libraries for a lifecycle model, Firecracker Unix-socket client, provisioning contracts, network/resource abstractions, and local overlay foundations. They are not integrated with the TypeScript application and do not constitute a running provider or verified production worker. |
| UI and AI | `src/app/studio/**`, `src/server/ai/**`, `src/server/agents/**` | Existing Code Studio and AI gateway should remain review-gated; generated code is untrusted and must only execute in an isolated execution plane. |
| Local infrastructure | `docker-compose.yml`, `.env.example`, `docs/sandbox/HOST_SETUP.md` | Optional PostgreSQL 17 fallback is isolated behind the `standalone-db` profile on host port 55432. Preserve it and the existing shared PostgreSQL service/configuration. |
| Tests | `tests/**`, `src/app/**/*.test.tsx`, `sandbox/host-manager/**` | Node test runner, Vitest, PostgreSQL integration tests, and Rust crate tests. No Docker/Kata provider integration or sandbox API tests exist. |

## Existing functionality to preserve

- Auth.js sessions, organization membership rules, role permissions, and current project/file APIs.
- Tenant RLS and the `withAuthorizedTenantTransaction` authorization boundary. Routes must not use raw `withTenantTransaction` for tenant-owned sandbox records.
- Project file object storage, audit logging, and migration checksum behavior.
- Workflow queue semantics and current fixed, allowlisted handlers.
- Existing Code Studio proposal/approval flows; creating a sandbox must not implicitly run generated code.
- The optional PostgreSQL 17 Compose service at `127.0.0.1:55432` and all existing local database data/configuration.
- Rust host-manager libraries and their current Firecracker-focused tests until a deliberate, documented provider migration is made.

## Gaps and security concerns

1. No TypeScript sandbox domain, persistence, lifecycle service, provider contract, Docker provider, sandbox API, or project authorization tests exist.
2. No separate sandbox execution worker or authenticated control-plane-to-worker protocol is integrated. The Next.js control plane must not invoke tenant code itself; the Docker provider must be invoked only by an execution-plane process.
3. There is no persistent workspace mount/sync from the existing project file/object store, preview gateway, worker registry/scheduler, resource metering, or sandbox-specific observability.
4. Existing Rust modules are libraries/foundations, not a production-ready daemon. Their Firecracker-oriented host assumptions and API are not an implementation of Kata.
5. Docker containers are appropriate for the local development path, not a production isolation claim for hostile customer workloads. Never mount the host Docker/containerd socket or host credentials into a sandbox. Docker daemon access remains a high-impact trust boundary for its worker.
6. Tenant access must be checked before every operation and persisted rows must use forced RLS and organization/project-consistent foreign keys. Idempotency must be scoped to an authorized tenant and reject re-use with a different request body.
7. Default-deny ingress/egress, metadata blocking, storage quotas, process/time limits, failure cleanup, and adversarial isolation are not established by the current code. Do not expose workloads to untrusted external users based on container startup tests.
8. The repository's accepted ADR-003 and existing sandbox documents specify Firecracker as the initial/product runtime and describe Ubuntu/EC2 validation. The current assignment instead selects Kata as the production isolation target, Cloud Hypervisor initially, Debian 13 workers, and does not require Firecracker initially. Treat the current assignment as the active decision; reconcile the old ADR and operational docs before the Linux/Kata milestone rather than silently implementing the old target.
9. The host setup documentation describes a local E2B/WSL2 development stack and a stopped Docker Desktop. Verify Docker Desktop availability without changing or restarting existing services before Docker integration testing.

## Recommended integration points

- Add sandbox records and per-tenant idempotency in a new migration; link every sandbox to both project and organization and apply forced RLS.
- Reuse authenticated-principal resolution, organization/project authorization, project stores, audit records, and the existing workflow queue for control-plane lifecycle requests. Never accept a client-selected runtime/provider; resolve it from a server-owned profile policy.
- Keep provider execution behind a typed contract and a separately run worker process. The web/API process may authorize, persist, enqueue, and report status, but not execute customer commands.
- Keep the initial Docker provider a local-development implementation. Preserve the existing Rust host manager as a separate foundation until a future Kata integration is designed.
- Follow current route patterns: bounded/validated JSON input, no-store JSON responses, generic external errors, and explicit authentication/authorization tests.

## Milestone 1 file-level implementation plan

1. `migrations/0009_sandbox_records.sql`: tenant-scoped sandbox records, lifecycle and resource-profile constraints, project/organization-consistent foreign keys, scoped idempotency, indexes, and forced RLS. Add a new migration only; do not edit `0001`–`0008`.
2. `src/server/sandboxes/sandbox-schema.ts`, `sandbox-lifecycle.ts`, and `sandbox-policy.ts`: validated lifecycle/profile/input schemas, legal transitions, and server-owned profile-to-resource/provider mapping.
3. `src/server/sandboxes/sandbox-provider.ts`, `docker-sandbox-provider.ts`, `sandbox-store.ts`, and `sandbox-service.ts`: provider-independent contract, Docker implementation, tenant-safe persistence, idempotent create/mutation operations, and lifecycle orchestration. Docker commands run only in a dedicated execution worker, never in the Next.js control plane.
4. `src/server/sandboxes/worker.ts` and `package.json`: a separately invokable local Docker execution worker using bounded, fixed job kinds and safe Docker arguments; no arbitrary host-shell payloads and no socket mounts inside customer containers.
5. `src/app/api/projects/[projectId]/sandboxes/route.ts` and sandbox-specific item/action/execute/status/metrics/preview routes: mirror existing project API conventions, recheck tenant/project authorization, enforce request/output/time limits, and emit the existing JSON error envelope.
6. `migrations`/API/provider tests in existing `tests/` conventions: transitions, provider contract and policy, tenant isolation/authorization, duplicate idempotency and mismatch, error recovery, and Docker integration only when a local daemon is available.
7. Update `docs/architecture/sandbox-architecture.md`, `sandbox-security.md`, `sandbox-provider-interface.md`, `docs/operations/sandbox-troubleshooting.md`, implementation status, and the project handoff/roadmap to state only what is implemented and verified.

## Dependencies, risks, and migration sequence

No new infrastructure dependency is required to complete the audit. PostgreSQL and the existing queue are already part of the application. A Docker client library or CLI choice must be justified against the local Windows/daemon setup; do not make Docker API access available to tenant code. The local Docker worker requires Docker Desktop/Engine, and actual Kata verification requires a supported Debian 13 Linux host with KVM and compatible Kata/containerd/Cloud Hypervisor components.

Sequence: (1) audit and confirm integration boundaries; (2) implement/test Milestone 1 persistence, policy, lifecycle, authorized API, and local Docker worker; (3) validate Docker locally without changing the existing database services; (4) only after Milestone 1 checks pass, align the old Firecracker documents/ADR with the active Kata decision and plan the worker/Kata milestones. Persistent workspaces, public previews, multi-worker scheduling, OCI image factory, production network enforcement, and actual KVM/Kata tests remain later work.

## Audit disposition

The audit is complete and the integration points above are the basis for Milestone 1. This document does not claim that Docker, Kata, a worker service, tenant isolation under execution, or any production isolation control has been implemented or verified.
