# 2027-01-01 — Agent Template Registry foundation
- Added migration `0010_agent_template_registry.sql` and the first organization-scoped registry for versioned agent environment definitions, with forced tenant RLS, immutable version content, lifecycle transitions, digest-only OCI references, idempotency and audit events.
- Added strict `forge.ai/v1` JSON validation, runtime compatibility declarations, and organization APIs to create/list/get templates, create immutable versions and validate saved versions. API-created versions remain drafts; no customer build/publish path or sandbox provisioning binding is exposed.
- Documented that existing agent definitions (prompts/tool allowlists) remain separate from execution templates. Image factory, standard images, workspace integration, Kata verification, agent runtime and private sharing are still future milestones.
- Verification: `npm run typecheck`, `npm run lint`, `npm test` (73 Node + 26 Vitest), `npm run build`, and `npm run test:integration` against disposable PostgreSQL 17 (42 passed, Docker case skipped; Docker provider integration separately passed against Debian 13 Slim). Lint has one pre-existing unused-variable warning in `tests/workflow-store.test.ts`.

# 2027-01-01 — Visual project roadmap flow
- Added `docs/roadmap/PROJECT_ROADMAP_FLOW.svg`, an accessibility-labelled dependency map spanning foundation, sandbox/security, product authoring, execution and release tracks.
- Integrated the artifact with `ROADMAP.md` and `TODO.md`; completed, in-progress, blocked and backlog items use the repository status vocabulary and TODO IDs.

# 2027-01-01 — APP-001b review-only app proposals
- Added strict parsing and validation for `forge-app-plan` proposals: project-relative canonical paths, no duplicate changes, no NUL content, 512 KiB/file, 20 changes/proposal and 8 MiB/proposal bounds.
- Added review diffs and explicit apply state to the Code Studio AI chat panel. Apply re-fetches project file metadata and writes additions/updates/deletes through existing tenant-authorized file APIs with optimistic SHA-256 checks for updates.
- Updated the server-controlled AI system prompt so file changes are proposed and never claimed as applied or executed.
- Added proposal parser/diff tests and AI chat proposal/apply component coverage. Local verification passes lint, typecheck, 83 unit/component tests and production build.

# 2027-01-01 — Workflow PR merged and local verification
- PR #4 merged migration `0008`, the durable queue store, standalone worker and typed repository enqueue helpers into `main`.
- Restoring dependencies, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass locally. Test output is 79 unit/component tests; migration application and database integration remain blocked by missing private DB configuration in this checkout.
- Added `/.vs/` to `.gitignore` so Visual Studio workspace indexes do not affect Turbopack builds.

# 2026-12-31 — Durable workflow queue foundation (WF-001)
- Added migration `0008_durable_workflow_jobs.sql` with queued/running/succeeded/failed states, bounded attempts and priorities, idempotency keys, worker leases and indexes for ready jobs and lease recovery.
- Added `src/server/workflows/workflow-store.ts` with idempotent enqueue, atomic multi-worker claims via `FOR UPDATE SKIP LOCKED`, heartbeat/lease renewal, worker-owned completion, bounded exponential retry, and abandoned-lease recovery. Payloads are capped at 64 KiB and job kinds/worker IDs/retry settings are validated.
- Added `tests/workflow-store.test.ts` covering validation, idempotency, atomic-claim SQL, lease ownership, retry and recovery. Tests and CI have not yet run for this branch; no worker process or task handlers are included in this first slice.

# Changelog

## 2027-01-01 — EC2 Firecracker jailer smoke validation
- Set up the user-provided Amazon Linux 2023 EC2 `m7i-flex.large` in `us-east-2` for validation; verified `/dev/kvm` access and restricted its permissions to `root:kvm` mode `0660`.
- Installed Firecracker and jailer v1.19.0 from the official SHA-256-verified x86_64 release, created the non-login `fc-vm-001` identity, and prepared a root-owned jail base.
- Booted one Ubuntu 24.04.5 guest with Firecracker CI kernel `vmlinux-6.18.69` through jailer. The test used cgroup v2 CPU, memory and pids limits, a per-VM network namespace with loopback only, and no guest NIC; the guest reached multi-user target and automatic root console.
- Terminated the halted guest and cleaned the temporary jail, namespace, cgroup and staged artifacts. No application code or infrastructure automation was added.
- This is a single-VM smoke result, not production or tenant-isolation evidence. Network policy, host-manager integration, image provenance, durable storage, audit, recovery and adversarial testing remain open. The instance is currently covered by user-confirmed AWS credits, which do not satisfy the repository's $0 incremental external-spend requirement.

## 2026-12-31 — Local E2B Embed development stack and Forge database
- Started the official E2B Embed Compose stack in Ubuntu WSL2 Docker Engine from pinned runtime commit `d0d46c7cffcc5013c89db5dbf5cb31385023891b`; the base template and official sandbox smoke test passed, reaching sandbox port 8080 through `http://127.0.0.1:3002`.
- Configured the local stack for $0 incremental spend: usage reporting disabled, 512 hugepages (1 GiB), NBD pool size 4, and one sandbox per node. Docker Desktop is stopped; its original Forge container and volume are preserved.
- Restored Forge into a separate `forge_ai_studio` database on E2B PostgreSQL 18.7, with distinct non-superuser `forge_migrator` and least-privileged `forge_app` roles. Migrations `0001`–`0007` are verified; runtime-role validation and all 40 PostgreSQL integration tests pass. Integration tests now accept a separate optional `TEST_ADMIN_DATABASE_URL` for fixtures that seed/clean across forced RLS; the test-only BYPASSRLS role used for verification was removed afterward.
- Updated `db:ensure-runtime-role` so a non-superuser migration role verifies the existing app role is least-privileged and fails explicitly if it is elevated, while a superuser can enforce the safe attributes.
- Added the `standalone-db` Compose profile so the repository's PostgreSQL 17 container is opt-in rather than an accidental second database; updated setup and handoff documentation.
- Configured WSL2 for a 12 GB memory cap and attempted a 24-hour idle timeout; the memory cap is effective, but WSL 3.0.5 still stopped Ubuntu and closed the database port after about 75 seconds idle (tracked as DEV-002). A detached WSL client is active as a temporary keepalive for this handoff; it does not persist across Windows restart or explicit shutdown. WSL2/E2B success is development evidence only and does not satisfy the Firecracker jailer or privileged isolation roadmap gates.

## 2026-12-31 — E2B Embed read-only assessment
- Confirmed E2B Embed is a self-hosted, open-source Firecracker platform, but its privileged one-host Compose deployment changes host kernel/network settings and has substantially higher memory/disk requirements than the current WSL2 setup can safely assume.
- Recorded that Embed carries its own Firecracker/runtime pins and unauthenticated host-only control endpoint; it is not a drop-in for the existing Rust host-manager foundation. That initial recommendation was superseded by the local WSL2 PoC above; the production-host caveat remains.

## 2026-12-31 — Zero-cost development requirement
- Recorded the requirement that development, sandbox iteration and verification use local/open-source services on existing hardware with no incremental paid provider, compute, API or CI spend; promotional credits do not qualify.
- The self-hosted E2B Embed PoC now runs locally; paid E2B/Daytona services are not part of the development path.

## 2026-12-31 — Phase 6 kickoff: static web starter
- Added a deterministic static web starter to empty Code Studio projects. It creates editable HTML, CSS and JavaScript files through the existing project-file API, only after confirming the project is empty; it never runs or previews generated code.
- Added template and component coverage for asset references, empty-project gating, non-overwrite behavior and partial file conflicts.
- Confirmed E2B PostgreSQL 18.7 is healthy, verified migration `0007_agent_definitions.sql`, and passed all 40 database integration tests. Rust host-manager workspace tests pass (13 tests).
- Verification: `npm run lint`, `npm run typecheck`, `npm test` (46 Node + 22 Vitest tests), `npm run build`, `npm run db:migrate`, `npm run test:integration`, and `cargo test --workspace`.
- Docker remains for development, CI dependencies and trusted control-plane services; Firecracker remains the isolation boundary for untrusted tenant execution.

## 2026-12-31 — Docs and handoff alignment after Phase 5 push
- Rebased the agent-slice commits onto the remote Phase 2 work (Rust host-manager, pinned Firecracker v1.19.0, staged guest boot, S2/S3 foundations) and pushed `main` (`4a506df..0a8c78d`), resolving one `docs/roadmap/CHANGELOG.md` conflict by keeping both entries.
- Aligned all handoff docs with the merged state: `TODO.md` (IDE-002/IDE-003 blockers now name jailer validation and S3 privileged execution; hardware note reflects verified `/dev/kvm` access, pinned Firecracker, the booted guest and the current Docker/WSL shutdown), `CURRENT_STATE.md` (46 Node + 17 Vitest local results, `0007` pending application, Docker stopped, CI runs for `1737c6c`/`0a8c78d` unchecked), `NEXT_STEPS.md`, `KNOWN_ISSUES.md` (coverage counts and pending 4-test integration file), `DATABASE_SCHEMA.md` (expected 40-test integration suite) and `AI_HANDOFF_PROMPT.md` (snapshot, verification commands and refreshed immediate priorities).
- No code changed in this entry; all statements about unrun checks remain explicit.

## 2026-12-31 — Firecracker guest artifacts staged
- Pinned and verified Firecracker v1.19.0 and jailer under WSL2 Ubuntu.
- Obtained official Firecracker CI x86_64 `vmlinux-6.1.188` and Ubuntu 24.04 squashfs artifacts from `20261230-4c4355622379-0`, recorded SHA-256 hashes, and converted the rootfs to a 1 GiB ext4 image.
- Validated the kernel/rootfs files and ext4 image with `file`, SHA-256, and `e2fsck -fn`.
- Successfully booted the staged 1-vCPU/256-MiB guest with Firecracker v1.19.0; Ubuntu 24.04 reached automatic root login.
- Captured 10-second host-process metrics: RSS 95,260 KiB, VSZ 270,496 KiB, CPU 20.6%.
- Started the Rust host-manager workspace under `sandbox/host-manager` with typed lifecycle transitions and a private Unix-socket Firecracker API client.
- `cargo test --workspace` passes; the WSL2 jailer launch remains blocked by jailed `/dev/kvm` access.
- Recorded host-path decision: WSL2 nested KVM only for validation, with snapshots as recovery evidence.
- Added `storage-manager` with immutable-base/per-VM overlay preparation and cleanup, VM-ID validation, and 2 focused tests.
- Added `network-manager` with per-VM namespace/TAP command interfaces, deterministic Linux interface names, VM-ID validation, and 2 focused tests.
- Added reconciliation decisions and an authenticated internal provision/status API with resource-profile and idempotency validation.
- Added S3 policy foundations: default-drop nftables rules, host/private-LAN blocking, authenticated preview target gating, resource bounds, audit events, cleanup/reconciliation tests and adversarial tests. Privileged S3 execution remains in progress.

## 2026-12-31 — Phase 5 kickoff: agent definitions and scoped tool catalog (AG-001, code pending full verification)
- Added `src/server/agents/tool-catalog.ts`: server-owned agent tool catalog (`project.read`, `project.create`, `project_file.read`, `project_file.write`, `ai.chat`) mapping every tool to the organization permission required to run it; agent allowlists may reference known IDs only.
- Added migration `0007_agent_definitions.sql`: tenant-scoped `agent_definitions` table (name/description/system prompt/status draft-active-archived/tool allowlist up to 16/optional model) with forced row-level security, unique `(organization_id, name)` and org-scoped listing index.
- Added pure validation (`agent-rules.ts`), route schemas (`agent-schema.ts`, zod), DB store (`agent-store.ts` with friendly unique-violation errors), and server-only `agent-service.ts` wrapping every operation in `withAuthorizedTenantTransaction` with `agent:read`/`agent:manage` actions plus `agent.created`/`updated`/`deleted` audit events (metadata carries names/status/tools only, never prompts).
- Added agent CRUD HTTP API: `GET/POST /api/organizations/[organizationId]/agents` and `GET/PATCH/DELETE /api/organizations/[organizationId]/agents/[agentId]`; list responses also return the tool catalog; errors map to 400/401/403/404/409.
- Added `agent:read` for owner/admin/member and `agent:manage` for owner/admin to the permission matrix; extended organization HTTP helpers with `serializeAgent` and an "already exists" conflict pattern.
- Added tests: `tests/agent-rules.test.ts` (6 Node unit tests: catalog, allowlist, field bounds, status enum, create/update validation) and new agent permission assertions in `tests/authorization.test.ts`; both files pass via `npx tsx@4.23.18 --test`. Added `tests/integration/agent-definitions.test.ts` (4 DB tests: authorized CRUD, duplicate-name conflict plus cross-tenant name reuse, member manage rejection, RLS deny-by-default/cross-tenant isolation) — NOT yet executed.
- Verification status: `npm run lint`, `npm run typecheck`, `npm test` (46 Node unit tests including the new agent tests, 17 Vitest component tests) and `npm run build` all pass locally in this clone; the `esbuild` postinstall script was blocked by npm's script allowlist, so its binary was installed manually with `node node_modules/esbuild/install.js` before the Vitest run. Migration `0007` is NOT yet applied and `tests/integration/agent-definitions.test.ts` (4 DB tests) is NOT yet executed: Docker Desktop and WSL are currently shut down on this host. No execution loop yet: agent prompts/allowlists are stored and validated but not yet enforced by the AI gateway.

## 2026-12-31 — Object-storage blob cleanup on project/organization deletion
- Added `src/server/storage/blob-cleanup-ops.ts`: `deleteProjectWithBlobCleanup` and `deleteOrganizationWithBlobCleanup` collect project-file object keys inside an authorized tenant transaction under a row lock, delete metadata rows, then remove blobs best-effort after commit (cleanup failures leave orphans instead of failing committed deletion).
- Added `lockProjectForDelete` (`project-store.ts`), exported `lockOrganization` (`membership-store.ts`), and object-key listing queries (`listProjectFileObjectKeys`, `listOrganizationProjectFileObjectKeys` in `file-store.ts`).
- Wired project delete (`repository.ts`) and organization delete (`membership-service.ts`) through the cleanup operations so deleting a project/organization removes its stored file bodies.
- Added 3 DB integration tests in `tests/integration/blob-cleanup.test.ts` (project cleanup/authorization/missing project, organization cleanup/authorization, best-effort failure tolerance); integration suite is now 36 tests.
- Verified locally: `npm run lint`, `npm run typecheck`, `npm test` (39 Node + 17 Vitest), `npm run test:integration` (36 DB tests), `npm run build`.
- Confirmed remote CI run `52898493211` passed lint, typecheck, test, build and the PostgreSQL 17 integration job on `7d59704` (and `52898154598` on `80eafa9`).

## 2026-12-31 — Code Studio AI chat panel
- Added `AiChatPanel` (`src/app/studio/ai-chat-panel.tsx`) to Code Studio: prompt composer, streaming NDJSON reader for `/api/projects/[projectId]/ai/chat`, incremental assistant text, provider/model header, context included/omitted/truncated summary, tool-call list, token usage, finish metadata, HTTP/stream error display, multi-turn history (last 20 text turns), Ctrl/Cmd+Enter submit and Cancel via `AbortController`.
- Attaches the currently open file path as project context when a request is sent; resets conversation state when switching organization/project.
- Added responsive three-column workspace styling (chat panel collapses below editor under 1100px) in `globals.css`.
- Added 3 Vitest component tests in `src/app/studio/ai-chat-panel.test.tsx` covering streamed events/request payload, multi-turn history plus HTTP errors, and cancellation; Vitest suite is now 17 tests.
- Verified locally: `npm run lint`, `npm run typecheck`, `npm test` (39 Node + 17 Vitest), `npm run build`.

## 2026-12-31 — Phase 3 AI core: model gateway, streaming chat, context assembly and metering
- Added provider-neutral AI contracts (`src/server/ai/model-provider.ts`), strict chat/tool/attachment validation and bounded untrusted project-context assembly (`ai-rules.ts`), fail-closed environment config resolution (`provider-config.ts`), and a server-only OpenAI-compatible streaming adapter (`openai-compatible-provider.ts`) supporting SSE and non-stream responses, fragmented tool calls, usage, timeouts/abort propagation, response caps and sanitized errors.
- Added `ai:chat` permission for owner/admin/member, `ai-gateway.ts` orchestration (authorized tenant context load, attachment selection, blob SHA-256 verification, NDJSON event stream, cancellation) and server-only `ai-service.ts`; provider is read from `AI_PROVIDER`/`AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL`/`AI_TIMEOUT_MS` and fails closed with 503 when unconfigured.
- Added authenticated `POST /api/projects/[projectId]/ai/chat` NDJSON streaming route with bounded body size (`AI_REQUEST_MAX_BYTES`), error mapping (400/401/403/404/503/500), `Cache-Control: no-store`, and `handleAiRouteError`.
- Added migration `0006_ai_usage_events.sql` with forced tenant RLS, `ai-usage-store.ts` metering and `ai.chat.completed`/`failed`/`cancelled` audit events (metadata excludes prompts and file content).
- Added shared `object-storage-service.ts` helper (reused by file-content service) and documented optional AI env vars in `.env.example`.
- Added tests: 5 Node unit tests in `tests/ai-rules.test.ts`, 4 Node unit tests in `tests/ai-provider.test.ts`, and 4 DB integration tests in `tests/integration/ai-gateway.test.ts` (happy path + metering/RLS/audit, mid-stream failure, authorization/validation/not-configured, cancellation). Updated `tests/authorization.test.ts` for `ai:chat`.
- Verified locally: `npm run db:migrate` (applied 0006), `npm run lint`, `npm run typecheck`, `npm test` (39 Node + 14 Vitest), `npm run test:integration` (33 DB tests), `npm run build`.

## 2026-12-31 — Organization lifecycle APIs, file content storage and Code Studio UI
- Added migration `0005_organization_member_read.sql`: user-scoped RLS policy lets authenticated users read organizations where they hold an active membership (tenant policies still govern tenant-context access).
- Added `withUserTransaction` and organization lifecycle routes under `/api/organizations` (list/create/get/update/delete), member list/add-by-email/role-change/remove, and ownership transfer; extended `membership-store`/`membership-service` with user organization listing, organization update/delete and active-user email lookup. Invitations add existing active users directly by email; pending invitation tokens remain future work.
- Added local object storage adapter (`src/server/storage/object-storage.ts`, `local-object-storage.ts`) with path-traversal-safe key validation and atomic writes; default root is `.data/object-storage` (ignored by Git), configurable via `OBJECT_STORAGE_DIR`.
- Added project file content rules/service/ops (`file-content-rules.ts`, `file-content-ops.ts`, `file-content-service.ts`): UTF-8 text files up to 512 KiB, 8 MiB per project, 200 files per project, content-addressed tenant/project/file-scoped object keys, SHA-256 integrity verification, `expectedSha256` conflict detection, best-effort blob cleanup and `audit_logs` events for create/update/delete.
- Added authenticated file-content API routes (`/api/projects/[projectId]/files` GET/POST, `/api/projects/[projectId]/files/[fileId]` GET/PUT/DELETE) with bounded JSON request bodies, quota/conflict/validation error mapping and `Cache-Control: no-store`.
- Built Code Studio UI at `/studio` with shared `AppShell` rail/topbar (Workspace and Code Studio active), organization/project onboarding, file explorer, text editor, dirty/save state, conflict errors and create/delete flows.
- Added tests: 7 Node unit tests (`file-content.test.ts`, `local-object-storage.test.ts`), 3 Vitest component tests (`code-studio-client.test.tsx`), 4 DB integration tests each for organization lifecycle and file content (`organization-lifecycle.test.ts`, `project-file-content.test.ts`).
- Updated docs (`README`, `docs/studio/CODE_STUDIO.md`, `DATABASE_SCHEMA`, handoff docs, TODO). Verified locally: `npm run db:migrate` (applied 0005), `npm run lint`, `npm run typecheck`, `npm test` (30 Node + 14 Vitest), `npm run test:integration` (29 DB tests), `npm run build`.

## 2026-12-31 — Code Studio kickoff: project APIs, file metadata, architecture and mockups
- Added authenticated project CRUD API routes (`/api/projects` GET/POST, `/api/projects/[projectId]` GET/PATCH/DELETE) using session auth and tenant/membership authorization; errors map to 400/401/403/404/500 generically with `Cache-Control: no-store`.
- Refactored project DB logic into testable `project-store.ts` and extended `repository.ts` with `getProject`/`updateProject`/`deleteProject`; added 2 schema tests and 4 API-store integration tests.
- Added project-file metadata service (`file-rules.ts`, `file-store.ts`, `file-service.ts`) over `project_files` with strict path/sha256/size/object-key validation, tenant-scoped CRUD, friendly unique-constraint errors; added 7 unit + 4 integration tests.
- Added Code Studio architecture document (`docs/studio/CODE_STUDIO.md`) and UI mockups (`docs/studio/mockups/code-studio-editor.svg`, `code-studio-workflow.svg`, `README.md`).
- Verified locally: `npm run lint`, `npm run typecheck`, `npm test` (23 Node + 11 Vitest), `npm run test:integration` (21 DB tests), `npm run build`.

## 2026-12-31 — Organization ownership guard and membership service
- Added migration `0004_organization_owner_guard.sql`: deferred constraint trigger requires every existing organization to keep at least one active owner, allowing atomic two-step ownership transfer and cascade organization deletion.
- Added `src/server/organizations/membership-store.ts` (transactional SQL with per-organization row locking) and `membership-service.ts` (`createOrganization`, `listOrganizationMembers`, `addOrganizationMember`, `updateOrganizationMemberRole`, `removeOrganizationMember`, `transferOrganizationOwnership`) using authorized tenant transactions.
- Made `withAuthorizedTenantTransaction` resolve membership and role inside the same transaction as tenant data access, removing the membership-check/transaction race.
- Added `organization-schema.ts` with validation tests (14 Node tests total) and `tests/integration/organization-ownership.test.ts` (6 DB tests including concurrent transfer race); integration suite is now 13 tests.
- Verified locally: `npm run db:migrate` (applied 0004), `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration` (13 pass), `npm run build`.

## 2026-12-31 — Auth hardening: rate limiting and session cleanup
- Added migration `0003_auth_rate_limits.sql` and DB-backed fixed-window rate limiting in `src/server/db/rate-limit-store.ts` / `src/server/auth/rate-limit.ts`.
- Login (`auth.ts`) now enforces per-email (10/15 min) and per-IP (30/15 min) limits before credential verification; registration enforces per-email (3/hour) and per-IP (5/hour) limits before hashing.
- Added `npm run db:cleanup-auth` to delete expired/revoked sessions and stale rate-limit records.
- Added `tests/integration/auth-hardening.test.ts` (2 tests: limiter limits/reset and cleanup); integration suite now has 7 tests.
- Verified locally: `npm run db:migrate` (applied 0003), `npm run db:cleanup-auth`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration` (7 pass), `npm run build`.

## 2026-12-31 — Tenant authorization enforcement and DB integration tests
- Added `authorizeOrganizationAction` and `withAuthorizedTenantTransaction`; project repository functions now require active membership and the matching permission before opening a tenant transaction.
- Added pure membership-authorization checks with unit tests (11 Node tests total).
- Added `tests/integration/tenant-isolation.test.ts` (5 DB tests) verifying `forge_app` least privilege, default-deny with no tenant context, tenant-scoped reads, user-scoped membership discovery, and cross-tenant write rejection.
- Added `npm run test:integration` and `npm run db:ensure-runtime-role` (idempotent role/grant setup for CI and existing volumes); CI now starts PostgreSQL 17 and runs migrations plus integration tests.
- Fixed migration checksum verification to normalize CRLF to LF, unblocking `npm run db:migrate` on Windows checkouts with `core.autocrlf=true`.
- Verified locally: `npm run db:migrate`, `npm run db:ensure-runtime-role`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run build`.

## 2026-12-30 — Local PostgreSQL verification, draft hardening, tests and hardware check
- Verified local Docker Compose PostgreSQL 17 (`forge-ai-studio-postgres`) on `127.0.0.1:55432`: healthy container, migrations `0001`/`0002` applied, migration runner idempotent, `forge_app` non-superuser without `BYPASSRLS`, and RLS default visibility checked.
- Documented local Windows PostgreSQL 19 on port `5433`, local PostgreSQL 17 on `5432`, and pgAdmin 4 connection details for the Docker instance.
- Hardened local project drafts with delete/clear-all, 50-draft and 8,000-character caps, quota-specific errors, storage re-read before writes, UUID fallback, and disabled placeholder controls.
- Added 11 Vitest component tests alongside the 8 existing node tests; CI now runs lint, typecheck, test and build.
- Recorded measured hardware (Lenovo 12LN000BUS, i5-13420H, 16 GB RAM, 512 GB Samsung SSD, Windows 11 Pro) and VM capability: Hyper-V/VBS active, WSL2 Ubuntu exposes VMX and `/dev/kvm` with nested KVM enabled, but current WSL user lacks `kvm` group access.
- Removed the committed `docs/forge-ai-studio-docs-v1.2.zip` archive and aligned handoff docs.
- Fixed fresh-clone typecheck by typing `RootLayout` children with `ReactNode` instead of Next-generated `LayoutProps`; updated the universal AI handoff prompt with the current local database/hardware state and next priorities.
- Confirmed CI passes lint, typecheck, test and build on `main` (GitHub Actions run `52865885063`).

## 2026-12-30 — Platform foundation milestone
- Added PostgreSQL pool and transaction-local tenant context.
- Added versioned schema migration for internal users, provider identity mapping, organizations, memberships, projects, project-file metadata and audit events.
- Added tenant RLS policies and user-scoped membership discovery.
- Added project repository functions and owner/admin/member authorization matrix.
- Added provider-neutral identity adapter contract with fail-closed behavior pending provider approval.
- Added migration runner with advisory locking and SHA-256 migration checksums.
- Added automated authorization unit tests and updated handoff/roadmap documentation.
- Live PostgreSQL migration/RLS verification remains pending because no database endpoint is configured.
# 2027-01-01 — Sandbox infrastructure audit and Milestone 1 foundation
- Audited the existing Next.js/PostgreSQL tenant architecture, durable workflow queue, Code Studio, and Rust Firecracker host-manager foundations; recorded gaps, risks, and a file-level Milestone 1 plan in `docs/architecture/sandbox-infrastructure-audit.md`.
- Added tenant-RLS sandbox/operation persistence, lifecycle and provider contracts, a server-selected Docker `standard` profile, asynchronous authenticated project APIs, and a separate `npm run worker:sandboxes` process.
- Added constrained Docker provider behavior and focused unit tests. Docker daemon integration, live metrics, authenticated previews, storage quotas/project-file sync, Kata, and production worker validation remain unverified or unimplemented; see `docs/architecture/sandbox-implementation-status.md`.
