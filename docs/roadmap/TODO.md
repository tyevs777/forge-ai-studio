# Master TODO

Statuses: BACKLOG, READY, IN_PROGRESS, BLOCKED, REVIEW, DONE. Mark DONE only with acceptance evidence.

[Visual roadmap flow](PROJECT_ROADMAP_FLOW.svg) — status and dependency view integrated with the IDs below.

## F0 — Discovery/repository
- [x] F0-001 Collect workstation inventory (DONE; user supplied PowerShell output).
- [x] F0-002 Enable and verify virtualization (DONE 2026-12-30; Hyper-V/VBS active, HypervisorPresent=True; WSL2 Ubuntu exposes VMX and `/dev/kvm` with kvm/kvm_intel loaded and nested=Y; Win32_Processor fields masked by active hypervisor).
- [x] F0-003 Choose safe Linux host path (DONE 2027-01-01; WSL2 nested KVM and an Amazon Linux 2023 EC2 host are validation paths only. A production host and cost model remain unapproved).
- [x] F0-004 Create GitHub repo and main branch (DONE).
- [x] F0-005 Commit documentation baseline (DONE).
- [x] F0-006 Add CI lint and build workflow (DONE; workflow runs lint, typecheck, test, build and PostgreSQL 17 role-setup/migration/integration tests; run 52898493211 passed on `7d59704`, run 52898154598 on `80eafa9`, baseline 52865885063 on `cf8f9d8`; standalone typecheck no longer depends on Next-generated `LayoutProps`).
- [x] F0-007 Verify `/dev/kvm` read/write in WSL2 Ubuntu (DONE 2026-12-31; `tyler` has group 991 (`kvm`) and read/write checks pass on `/dev/kvm`; device is `root:kvm`, mode `crw-rw----`; Firecracker not installed).

## DEV — Local development infrastructure
- [x] DEV-001 Run E2B Embed locally on Ubuntu WSL2 and cohost Forge PostgreSQL (DONE 2026-12-31; official E2B runtime pinned at `d0d46c7cffcc5013c89db5dbf5cb31385023891b`, Compose stack healthy and official sandbox smoke test passed; PostgreSQL 18.7 hosts a separate `forge_ai_studio` database with distinct `forge_migrator` and least-privileged `forge_app` roles. E2B usage reporting is off, hugepages are capped at 1 GiB and node capacity at one sandbox. Forge migrations `0001`–`0007` are verified and all 40 database integration tests pass using a test-only RLS fixture administrator. Docker Desktop is stopped and its original Forge volume is preserved. This is a $0-incremental-cost local development PoC, not production-like host evidence.)
- [ ] DEV-002 Resolve WSL idle-timeout behavior (OPEN; `%UserProfile%\\.wslconfig` has `vmIdleTimeout=86400000`, but WSL 3.0.5 stopped Ubuntu and closed port `55433` after about 75 seconds idle. A detached `wsl.exe -d Ubuntu -- sleep infinity` client is active as a temporary keepalive for this handoff; WSL reports Running, E2B services are healthy, and port `55433` is reachable. The process ends on Windows restart or `wsl.exe --shutdown`; find a durable supported solution.)

## S1 — Linux/KVM/Firecracker
- [x] S1-001 Install supported Linux host (DONE for validation 2027-01-01; Amazon Linux 2023 on EC2, kernel 6.18.65, x86_64, `/dev/kvm` available. This is not a production approval; current AWS-credit usage does not satisfy the $0 incremental-spend requirement).
- [x] S1-002 Verify /dev/kvm access (DONE 2027-01-01 on EC2; `/dev/kvm` is `root:kvm` mode `0660`, `ec2-user` belongs to `kvm`, and read/write access passes; WSL2 access remains verified by F0-007).
- [x] S1-003 Pin Firecracker and validate environment (DONE 2027-01-01 on EC2; official x86_64 v1.19.0 archive SHA-256 verified as `400ed33374acad0ab938d0462bfcc4b86a972ea0ae36c8caaab2cf9dc9df5d4a`; Firecracker and jailer installed in `/usr/local/bin`; WSL2 installation remains under `~/.local/bin`).
- [x] S1-004 Build/obtain minimal guest kernel and rootfs (DONE 2027-01-01; EC2 smoke artifacts used official Firecracker CI x86_64 `vmlinux-6.18.69` and Ubuntu 24.04.5 rootfs, with local SHA-256 recorded; converted to a validated 1 GiB ext4 image. The temporary EC2 artifacts were cleaned after the smoke test; WSL2's `vmlinux-6.1.188` artifacts remain staged).
- [x] S1-005 Boot one microVM (DONE 2027-01-01 on EC2; jailed Firecracker v1.19.0 booted Ubuntu 24.04.5 with 1 vCPU/512 MiB; API requests returned 204 and systemd reached multi-user target with automatic root console. Guest networking was not configured).
- [x] S1-006 Run through jailer with least privilege (DONE for one-VM validation 2027-01-01 on EC2; jailer ran as uid/gid 993 (`fc-vm-001`), with a private network namespace and cgroup v2 limits. WSL2 jailer access to `/dev/kvm` remains blocked).
- [x] S1-007 Validate CPU/RAM limits and seccomp (DONE 2027-01-01; EC2 cgroup v2 enforced `cpu.max=100000 100000`, `memory.max=1073741824`, and `pids.max=64`; Firecracker's default seccomp was retained, with no `--no-seccomp` flag used).

## S2 — Host manager
- [x] S2-001 Create Rust workspace/crates (DONE 2026-12-31; `sandbox/host-manager` workspace contains `host-manager-core` and `firecracker-client` crates).
- [x] S2-002 Typed lifecycle state machine (DONE 2026-12-31; core crate models the documented lifecycle and rejects invalid transitions; 2 Rust tests pass).
- [x] S2-003 Firecracker Unix-socket client (DONE 2026-12-31; private Unix-socket GET/PUT client exists with timeout/error handling; workspace tests pass).
- [x] S2-004 Storage manager/overlays (DONE 2026-12-31; `storage-manager` crate defines immutable-base/per-VM overlay interfaces, creates disposable local overlays through `cp --reflink=auto --sparse=always`, validates VM IDs, cleans up overlays, and passes 2 tests).
- [x] S2-005 Network namespace/TAP manager (DONE 2026-12-31; `network-manager` crate defines per-VM namespace/TAP lifecycle commands, deterministic interface names within Linux limits, VM-ID validation, and 2 focused tests).
- [x] S2-006 Heartbeat and reconciliation (DONE 2026-12-31; core reconciliation computes start/stop/destroy/quarantine decisions for desired-versus-observed records and passes 2 focused tests).
- [x] S2-007 Internal provisioning API (DONE 2026-12-31; `host-manager-api` provides authenticated workload-identity checks, validated provision requests, idempotency-key validation, status storage, GET/POST handlers, and 3 tests).

## S3 — Security/operations
- [ ] S3-001 Default-deny nftables (IN_PROGRESS; ruleset generation and unit coverage exist, but privileged nftables application is not yet exercised).
- [ ] S3-002 Block guest access to host/private LAN (IN_PROGRESS; policy generation and unit coverage exist, but end-to-end namespace/egress isolation is blocked).
- [ ] S3-003 Authenticated preview proxy (IN_PROGRESS; token and target gate exist with unit coverage, but proxy forwarding and ingress integration are not yet exercised).
- [ ] S3-004 Resource quotas/disk-pressure guard (IN_PROGRESS; typed resource-profile bounds exist, but host cgroups/disk-pressure enforcement is not yet integrated).
- [ ] S3-005 Logs, metrics and audit (IN_PROGRESS; typed audit events exist, but durable logging, metrics, and privileged-action audit integration are not implemented).
- [ ] S3-006 Crash cleanup and backup recovery tests (IN_PROGRESS; local cleanup/reconciliation tests exist, but crash, restore, and backup-recovery tests remain blocked).
- [ ] S3-007 Isolation/adversarial tests (IN_PROGRESS; input-policy tests exist, but privileged VM/tenant isolation tests are blocked).

## Product tracks
- [ ] AT-001 Agent Template Registry foundation (IN_PROGRESS; strict `forge.ai/v1` JSON schema, organization-scoped version records/RLS, immutable definitions, lifecycle checks, idempotent CRUD/version/validate APIs and audit events are implemented; unit + PostgreSQL 17 integration pass. Add cursor pagination and API route tests; retain draft-only lifecycle until a trusted build/publish pipeline exists.)
- [ ] AT-002 OCI agent image factory (BACKLOG; pinned Debian 13 layers, reproducible base/Python builds, digest tracking, scanning, SBOM, provenance/signing and registry retention.)
- [ ] AT-003 Standard agent template images (BLOCKED on AT-002; build and validate base/Python first, then Node/TypeScript, Java, Go, Rust, .NET and Full-Stack without duplicating layers.)
- [ ] AT-004 Template-to-sandbox provisioning (BLOCKED on trusted AT-002 publication and workspace prerequisites; only resolve published digest-pinned versions, enforce server-owned runtime policy, and validate actual Docker/Kata compatibility.)
- [ ] AT-005 Agent runtime integration (BACKLOG; adapter interface, tool permissions, initialization/readiness, scoped short-lived credentials, artifact handling and observability; never run it in the control plane.)
- [ ] AT-006 Customer template management (BACKLOG; safe approved-base customization, org visibility/access controls, publishing workflow and project version pinning; no unrestricted Dockerfile/daemon control.)
- [ ] SBOX-001 Sandbox control-plane foundation (IN_PROGRESS; acceptance: tenant-authorized sandbox persistence and lifecycle, server-owned profiles/provider selection, a typed provider contract, separate local Docker execution worker, idempotent API operations, and focused unit/authorization/integration tests. Do not execute tenant code in the Next.js control plane; do not claim Docker is production isolation.)
- [x] P1-001 Next.js application shell (lint/typecheck/test/build pass).
- [x] P1-001a Local project drafts (browser interaction verified).
- [x] P1-001b Harden local project draft flow (DONE; delete/clear-all, 50-draft and 8,000-character caps, quota-specific errors, storage re-read before write, UUID fallback, disabled placeholders; 11 Vitest component tests pass).
- [ ] P1-002 Identity and multi-tenancy (IN_PROGRESS; provider and lifecycle policy remain open).
  - [x] Define organization tenant boundary and owner/admin/member roles.
  - [x] Add provider-neutral identity adapter contract and fail-closed resolver.
  - [x] Add initial permission matrix and unit tests.
  - [x] Add PostgreSQL identity, organization, membership and tenant data schema.
  - [x] Add RLS policies and tenant transaction helpers.
  - [ ] Select and implement identity provider/session lifecycle.
  - [x] Verify migration and RLS with PostgreSQL runtime role (DONE; `tests/integration/tenant-isolation.test.ts` 5 tests pass against `forge_app`; `npm run db:migrate` skips 0001/0002).
  - [x] Add login/registration rate limiting and expired-session cleanup (DONE; migration `0003_auth_rate_limits.sql`, DB-backed per-email/per-IP limits in login and registration, `npm run db:cleanup-auth`, 2 integration tests in `tests/integration/auth-hardening.test.ts`).
  - [x] Add last-owner guard and transactional ownership transfer (DONE; migration `0004_organization_owner_guard.sql` deferred constraint trigger, `membership-store`/`membership-service` with per-org row locking and atomic transfer; 6 integration tests including concurrent transfer race).
  - [x] Add organization lifecycle APIs (DONE; `/api/organizations` list/create, `/api/organizations/[organizationId]` GET/PATCH/DELETE, members list/add-by-email/role-change/remove, ownership transfer; migration `0005_organization_member_read.sql` adds user-scoped member-read RLS policy; 4 integration tests in `organization-lifecycle.test.ts`. Invitation tokens and pending invites remain a future enhancement; members are added directly by email).
- [x] P1-003a Enforce tenant authorization before tenant transactions (DONE; `withAuthorizedTenantTransaction` / `authorizeOrganizationAction` resolve active membership and role before setting RLS context; `listProjects` and `createProject` now require it; unit tests added).
- [x] P1-003 PostgreSQL schema/migrations and tenant-scoped project persistence (DONE; schema and repository foundation with migrations `0001`–`0007` applied locally on E2B PostgreSQL 18.7 at `127.0.0.1:55433`; CI remains PostgreSQL 17. Migration runner is idempotent and CRLF-normalized for Windows checkouts; `forge_app` is non-superuser/no BYPASSRLS; all 40 DB integration tests pass using `TEST_ADMIN_DATABASE_URL` for fixture setup/cleanup.)
- [x] P1-004 Authenticated project CRUD API (DONE; `/api/projects` GET/POST and `/api/projects/[projectId]` GET/PATCH/DELETE with session auth + tenant/membership authorization, generic error mapping, store/service split and 4 DB tests).
- [x] IDE-001a Code Studio architecture and UI mockups (DONE; `docs/studio/CODE_STUDIO.md`, `docs/studio/mockups/code-studio-editor.svg`, `code-studio-workflow.svg`, `mockups/README.md`).
- [x] IDE-001b Project-file metadata service (DONE; `file-rules`/`file-store`/`file-service` over `project_files` with strict path/sha256/size/object-key validation, tenant-scoped CRUD, duplicate handling; 7 unit + 4 integration tests).
- [x] IDE-001 Code Studio editor and file explorer (DONE; `/studio` shared-shell UI with organization/project pickers, file explorer, text editor, dirty state, save/conflict handling, create/delete; file-content APIs under `/api/projects/[projectId]/files` with 512 KiB/file, 8 MiB/project and 200-file quotas, `expectedSha256` optimistic concurrency, local filesystem `ObjectStorage` adapter at `OBJECT_STORAGE_DIR` default `.data/object-storage`, integrity verification, `audit_logs` events and best-effort blob cleanup when files, projects or organizations are deleted; 7 unit + 3 Vitest + 7 DB integration tests; text files only, no terminal/preview/Git).
- [ ] IDE-002 Sandbox terminal and preview (BLOCKED; broker/sandbox host not implemented — requires the sandbox track: jailer-validated host execution (S1-006), privileged S3 policy execution (S3-001–S3-007) and host-manager orchestration; WSL2 remains validation-only).
- [ ] IDE-003 Git integration (BLOCKED; design in `docs/studio/CODE_STUDIO.md` §3.6; requires sandbox broker/file sync and durable repo storage).
- [x] AI-001 Provider-neutral model gateway (DONE; `src/server/ai/` defines provider-neutral message/event contracts, fail-closed env configuration validation, and a server-only OpenAI-compatible `/chat/completions` adapter with SSE and non-stream parsing, timeouts/abort propagation, response caps and generic sanitized errors; no provider credentials in client code; `ai:chat` permission granted to owner/admin/member).
- [x] AI-002 Streaming chat/tool calling (DONE; authenticated `POST /api/projects/[projectId]/ai/chat` NDJSON stream with bounded request/tool/attachment validation, bounded project-context assembly that escapes delimiter text and verifies blob SHA-256, normalized `start`/`context`/`text_delta`/`tool_call`/`usage`/`done`/`error` events, client-cancel abort, migration `0006_ai_usage_events.sql` tenant-RLS usage metering and `ai.chat.*` audit events; Code Studio `AiChatPanel` consumes the stream with streaming text, context/tool/usage display, history, error states, open-file attachment and cancel; 9 Node unit + 3 Vitest component + 4 DB integration tests; server-side tool execution loop and per-org AI quotas/rate limits remain future work).
- [ ] AG-001 Agent definitions and scoped tools (IN_PROGRESS).
  - [x] Add server-owned agent tool catalog with permission mapping (DONE; `src/server/agents/tool-catalog.ts` lists `project.read`, `project.create`, `project_file.read`, `project_file.write`, `ai.chat` and maps each to an organization permission; allowlists accept known IDs only).
  - [x] Add tenant-scoped agent-definition persistence and CRUD API (DONE; migration `0007_agent_definitions.sql` with forced tenant RLS, tenant-scoped CRUD routes, role permissions and audit events. Verified locally: lint, typecheck, `npm test` (46 Node + 22 Vitest tests), build, `npm run db:migrate` (applied `0007`) and `npm run test:integration` (40 tests, including all 4 agent-definition cases, pass against PostgreSQL 18.7).
  - [ ] Enforce agent system prompts and tool allowlists in the AI gateway/chat route.
  - [ ] Add server-side tool execution loop with per-tool permission checks.
  - [ ] Add agent management UI and conversation persistence.
- [ ] WF-001 Durable workflow execution (IN_PROGRESS; queue foundation merged through PR #4; migration, deployment and remaining handlers remain open).
  - [ ] Add PostgreSQL `workflow_jobs` schema with idempotency, priorities, bounded attempts, status and lease constraints (migration `0008`; implemented, verification pending).
  - [ ] Add typed queue operations for enqueue, atomic claim, heartbeat, completion, retry/backoff and abandoned-lease recovery (`workflow-store.ts`; implemented, verification pending).
  - [ ] Add unit coverage for validation, idempotency, `SKIP LOCKED`, lease ownership, retry and recovery (`tests/workflow-store.test.ts`; implemented, verification pending).
  - [x] Add a separately runnable worker process with graceful shutdown, bounded polling, lease heartbeats and a handler registry (`npm run worker:workflows`).
  - [x] Add allowlisted handlers for repository health and fixed CI checks (lint/typecheck/test/build).
  - [ ] Add domain handlers for agent continuation, generic queued-task processing and research/improvement preparation.
  - [ ] Add recurring scheduling, operational metrics, dead-letter inspection and integration tests.
- [ ] APP-001 Visual app builder (IN_PROGRESS).
  - [x] APP-001a Add a deterministic static web starter for empty Code Studio projects (DONE; offers only after file listing confirms empty, creates `index.html`, `styles.css` and `app.js` through tenant-scoped file APIs, never overwrites, reports partial conflicts, and does not run code; covered by 2 template tests and 3 component tests).
  - [x] APP-001b Generate app-specific plans and file changes from natural-language requests with reviewable diffs and explicit apply approval (DONE; AI responses may emit a bounded `forge-app-plan` JSON fence, the Code Studio chat panel validates and renders review diffs, and apply writes through existing tenant-authorized file APIs only after explicit approval; 3 proposal tests and 1 chat-proposal component test pass; build/test execution remains blocked by sandbox gates).
  - [ ] APP-001c Build and test generated apps only in an isolated sandbox after jailer, network, resource and recovery gates pass; the development path must use local open-source software and existing hardware with no paid cloud/sandbox/API dependency or reliance on promotional credits.
- [ ] DEP-001 Deployment and rollback (BLOCKED; requires isolated build artifacts and an approved deployment target/environment).
  - [ ] Add immutable release records, approval-gated publication and verified rollback to a prior artifact.

## Hardware note
Lenovo 12LN000BUS, Intel 13th Gen Core i5-13420H (8C/12T), ~16 GB RAM, Samsung 512 GB SSD, Windows 11 Pro build 26300. Virtualization is active via Hyper-V/VBS; WSL2 Ubuntu exposes VMX with verified read/write `/dev/kvm` access (`tyler` in `kvm` group) and Firecracker v1.19.0 pinned under `~/.local/bin`; a 1-vCPU/256-MiB guest has booted and reached Ubuntu root login (see S1-005). Docker Desktop is stopped. The WSL2 12 GB memory cap is effective, but the configured 24-hour idle timeout did not prevent shutdown after about 75 seconds (DEV-002). The E2B stack uses a 1 GiB hugepage pool and one-sandbox node limit; its PostgreSQL 18.7 service hosts Forge's separate database at `127.0.0.1:55433`. The original Docker Desktop Forge volume is preserved. Full details in docs/handoff/CURRENT_STATE.md and docs/sandbox/HOST_SETUP.md.
