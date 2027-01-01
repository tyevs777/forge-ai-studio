# Forge AI Studio

An all-in-one AI development platform for professional developers and nontechnical creators.

## Current architecture
- Next.js, React and TypeScript modular monolith.
- Self-hosted PostgreSQL with versioned migrations and row-level security.
- Auth.js credentials authentication with bcrypt password hashing and revocable sessions.
- Internal user IDs remain canonical; organization membership and tenant authorization are enforced server-side.
- Code Studio at `/studio`: organization/project pickers, file explorer, text editor powered by server-backed project files, and an AI chat panel. Review-only app-change proposals can display bounded file diffs and require explicit approval before existing tenant-authorized file APIs apply them. File text content lives in a local object-storage adapter (`OBJECT_STORAGE_DIR`, default `.data/object-storage`) with metadata in PostgreSQL, optimistic-concurrency saves and audit events.
- Provider-neutral AI gateway (`POST /api/projects/[projectId]/ai/chat`): server-side OpenAI-compatible streaming adapter with bounded project context, tool-call events, usage metering in `ai_usage_events` and audit events; the Code Studio chat panel streams responses, attaches the open file and supports cancel. Configuration comes from `AI_PROVIDER`/`AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL` (optional `AI_TIMEOUT_MS`); when unset the route fails closed with 503. No server-side tool execution loop yet.
- Durable workflow queue (WF-001, first slice): PostgreSQL migration `0008_durable_workflow_jobs.sql` and `src/server/workflows/workflow-store.ts` provide idempotent enqueue, priority scheduling, atomic `FOR UPDATE SKIP LOCKED` claims, renewable worker leases, bounded exponential retries and abandoned-lease recovery. A standalone worker is available via `npm run worker:workflows`; it polls the queue, renews leases, recovers abandoned jobs and gracefully stops after its current job. Built-in handlers cover `repository.health` and `repository.verify` (fixed `npm run lint`, `typecheck`, `test` and `build` checks); typed enqueue helpers are in `workflow-tasks.ts`. Agent execution and research/improvement handlers still need domain integrations. Verification runs scripts from the worker's checked-out Forge repository; do not point this worker at untrusted project checkouts or enable arbitrary command payloads.
- Sandbox foundation (SBOX-001, in progress): tenant-RLS lifecycle records, idempotent project APIs, a server-selected Docker `standard` provider, and a separate `npm run worker:sandboxes` process. Only the local Docker profile is wired; reserved Kata/Wasmtime profiles fail closed. Docker integration passed against Debian 13 Slim and the authenticated metrics API reads live Docker stats; authenticated preview and Forge workspace synchronization remain unavailable.
- Agent definitions (Phase 5): `/api/organizations/[organizationId]/agents` and `/api/organizations/[organizationId]/agents/[agentId]` provide tenant-scoped CRUD over agent records (system prompt, status, scoped-tool allowlist from the server-owned catalog, optional model) with `agent:read`/`agent:manage` permissions and audit events; agent execution is not implemented yet.
- Agent template registry (add-on, in progress): organization-scoped, immutable version records with strict JSON schema validation, digest-only image references, lifecycle constraints, idempotent CRUD/version APIs, and tenant RLS. API-created versions remain drafts; no image factory, publish workflow, sandbox provisioning integration, or agent runtime exists yet.
- Windows remains the operator workstation. Docker is the local sandbox provider; the approved production direction is Debian 13 Linux workers with containerd and Kata Containers (Cloud Hypervisor initially, QEMU/KVM as an alternative). Firecracker remains a possible future option, not the current production target. No Kata worker has been verified. Terminal, authenticated preview and Git integration in Code Studio remain blocked on the sandbox track.

## Getting started
1. Install Node.js 22.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and replace all placeholders with strong, distinct secrets.
4. Generate `AUTH_SECRET` using `npx auth secret`.
5. Start the local E2B Embed stack in Ubuntu WSL2 (Docker Desktop is stopped on this workstation):
   `wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait`
6. Apply schema migrations with `npm run db:migrate`.
7. Start Forge with `npm run dev`.
8. Create an account at `/register`, then sign in at `/login`.
9. Open `/` for the workspace or `/studio` for Code Studio; project file bodies are stored under `.data/object-storage` unless `OBJECT_STORAGE_DIR` is set.

This workstation's E2B Embed PostgreSQL is shared by the E2B stack and Forge as separate databases and roles; Forge connects through `127.0.0.1:55433`. E2B runs inside Ubuntu WSL2, uses the existing Docker Engine, disables usage reporting, and is capped at one sandbox. WSL has auto-stopped after about 75 seconds idle despite the configured timeout; a detached `wsl.exe -d Ubuntu -- sleep infinity` client currently keeps it active, but this workaround ends on Windows restart or `wsl.exe --shutdown` (DEV-002). Its local setup and caveats are recorded in `docs/sandbox/HOST_SETUP.md`. To stop the stack without deleting data, run the same Compose command with `down` instead of `up -d --wait`; never use `down -v` for routine shutdown.

## Local database and pgAdmin 4
- E2B Compose runs PostgreSQL 18.7; Forge uses a separate `forge_ai_studio` database with `forge_migrator` for migrations and least-privileged `forge_app` for runtime traffic. The shared local database has migrations `0001`–`0007`; migrations `0008`–`0010` were validated only in disposable PostgreSQL 17 test containers and have not been applied to the user's database. The complete integration suite passed in a disposable database (42 passed, one Docker test skipped; Docker provider test passed separately). Never use migration credentials for application traffic.
- Windows PostgreSQL services remain separate on ports **5432** and **5433**. E2B PostgreSQL is exposed to Windows only on loopback port **55433**.
- To inspect the Forge database in pgAdmin 4, connect to host `127.0.0.1`, port `55433`, database `forge_ai_studio`, using `forge_app` for application-style access or `forge_migrator` for migrations. Use the corresponding Forge credentials from `.env`; loopback SSL is not required. Do not commit `.env`.
- The repository's PostgreSQL 17 container is an optional fallback under the `standalone-db` Compose profile, bound to `127.0.0.1:55432`. Start it with `docker compose --profile standalone-db up -d` only when deliberately choosing that database, and update both database URLs in `.env` accordingly. The default Compose invocation selects no database; this fallback does not reuse the preserved Docker Desktop volume.
- Database integration fixtures require an administrator that can seed/clean across forced RLS. Set `TEST_ADMIN_DATABASE_URL` to a private test-only administrator connection when the migration role cannot bypass RLS; CI can continue to fall back to its migration connection. Runtime assertions always use `forge_app`.
- Useful checks: `wsl.exe -d Ubuntu -- docker ps`, `npm run db:migrate`, `npm run db:ensure-runtime-role`, `npm run test:integration`, and `npm run db:cleanup-auth`.

## Validation
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:integration` (requires E2B PostgreSQL and `.env`; set private `TEST_ADMIN_DATABASE_URL` when the migration role cannot bypass forced RLS)
- `npm run build`

## Documentation
See `docs/PROJECT_OVERVIEW.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/IDENTITY_TENANCY_REQUIREMENTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/roadmap/`, `docs/handoff/` and `docs/sandbox/HOST_SETUP.md`.
