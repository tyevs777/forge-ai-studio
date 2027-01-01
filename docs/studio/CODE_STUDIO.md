# Code Studio Architecture — Phase 4

Status: PARTIALLY IMPLEMENTED — editor UI, file explorer, project file metadata/content persistence, local object storage and audit events are implemented; terminal broker, preview proxy, Git integration and debugging are deferred. No sandbox runtime is selected.
Scope: editor UI, file explorer, project file persistence, terminal broker, preview proxy, Git integration, and deferred debugging for the Code Studio domain.

Any execution environment described below is a future design sketch, not an approved product architecture. Firecracker/KVM and a jailer are possible options only. GitHub Codespaces is limited to trusted developer work within the included free allowance; it is not a tenant sandbox.

Related docs: `docs/roadmap/ROADMAP.md` (Phase 4), `docs/SYSTEM_ARCHITECTURE.md`, `docs/IDENTITY_TENANCY_REQUIREMENTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/sandbox/SECURITY.md`, `docs/sandbox/NETWORKING.md`, `docs/sandbox/PROVISIONING_API.md`, `docs/sandbox/STORAGE.md`, `docs/handoff/CURRENT_STATE.md`.

## 1. Hard security boundary

- **Never execute untrusted code, build scripts, package installs, Git hooks or shell commands in the Next.js web/API process.** The control plane only authenticates, authorizes, stores metadata, issues leases and brokers constrained traffic.
- If a sandbox is selected in the future, terminal, preview, exec, Git and debug traffic must pass through an authorized control-plane broker and a separately isolated execution service, never directly from the browser to a host or guest.
- **Never expose to tenants or guests:** privileged runtime APIs/sockets, host shell, host filesystem, host credentials, database or object-storage credentials, platform secrets, other tenants' execution environments, or the management network.
- Assume guest code, repositories, prompts, dependencies and tool output are malicious (see `docs/sandbox/SECURITY.md`). Treat all file content, paths, terminal input/output and Git metadata as untrusted input to the control plane; validate, cap and never log secrets.
- A future execution design must define its own isolation controls, tenant boundaries, network policy, resource limits, image integrity and recovery tests before untrusted use. Firecracker/jailer-related material in `docs/sandbox/*` is exploratory only.
- Guest images contain no platform credentials. Any task credential mounted or injected into a guest is short-lived, scoped to one project/sandbox/operation and audited.

## 2. Current repo baseline (facts this design builds on)

- `project_files` table exists in migration `0001`: `organization_id`, `project_id`, `path` (1–1024 chars, no leading `/` or `..` segments), `object_key`, `content_sha256`, `size_bytes`, timestamps, `UNIQUE(project_id, path)` and `UNIQUE(organization_id, object_key)`. RLS is enabled and forced on `project_files`.
- File bodies are not stored in PostgreSQL. Durable source/artifacts belong in Git and object storage (`docs/sandbox/STORAGE.md`). A local filesystem `ObjectStorage` adapter is implemented (`src/server/storage/`) under `OBJECT_STORAGE_DIR` (default `.data/object-storage`); keys are server-generated as `org/<org>/project/<project>/files/<fileId>/<sha256>` and validated against traversal. Deleting a file, project or organization removes blobs best-effort (`blob-cleanup-ops.ts`); a production object-storage provider, encryption/lifecycle policy and background orphan reconciliation remain open.
- Implemented HTTP routes: `/api/organizations/**` (list/create/get/update/delete, members, ownership transfer) and `/api/projects/**` (CRUD plus `/api/projects/[projectId]/files` GET/POST, `/api/projects/[projectId]/files/[fileId]` GET/PUT/DELETE, and `/api/projects/[projectId]/ai/chat` POST NDJSON stream). File-content routes enforce UTF-8 text, 512 KiB/file, 8 MiB/project, 200 files/project, `expectedSha256` optimistic concurrency, SHA-256 integrity verification on read, best-effort blob cleanup on failed writes and `audit_logs` events (`project_file.created`/`updated`/`deleted`). AI chat uses `ai:chat`, bounded untrusted project context, provider-neutral events, `ai_usage_events` metering and `ai.chat.*` audit events; the `/studio` `AiChatPanel` streams these events with open-file attachment, history, metadata display, error handling and cancel, while server-side tool execution remains future work.
- `/studio` UI implements organization/project onboarding and pickers, file explorer, text editor with dirty/save state, conflict display, and create/delete. Local project drafts in `src/app/workspace-client.tsx` remain browser `localStorage` only and are not tenant-scoped.
- Permission matrix (`src/server/auth/authorization.ts`) currently covers organization/membership/project actions only; file-content routes currently use `project:read`/`project:create`/`project:update` rather than dedicated `project_file:*` actions. `audit_logs` table and RLS exist; file create/update/delete events are emitted.
- Sandbox host manager, provisioning API, guest agent, terminal/preview brokers and scheduler are not selected or implemented. The existing host-manager and microVM work is exploratory (`docs/handoff/CURRENT_STATE.md`).

## 3. Component design

### 3.1 Project APIs (foundation)

- Add authenticated HTTP routes for organizations, projects and project files that call server services wrapped in `withAuthorizedTenantTransaction` (or `authorizeOrganizationAction` first). Never call raw `withTenantTransaction` from routes.
- Extend `OrganizationAction` and the permission role matrix with Code Studio actions, at minimum: `project_file:read`, `project_file:write`, `project_file:delete`, `sandbox:connect`, `terminal:connect`, `preview:open`, `git:read`, `git:write`, `git:push`. Owner/admin/member default mapping is an open decision (see §6).
- Every route resolves the session user, active organization membership, project ownership and action permission inside the same transaction as data access. Requests without tenant context fail closed under RLS.
- Enforce request limits in routes: bounded body sizes, paginated listings, path validation, rate limits (reuse DB-backed limiter pattern) and consistent error envelopes that do not leak object keys or stack details.
- Audit helper writes append-only `audit_logs` rows (`organization_id`, `actor_user_id`, `action`, `resource_type`, `resource_id`, `metadata`) inside the authorized tenant transaction; metadata must exclude tokens, file contents and secrets.

### 3.2 Project file persistence and object storage boundary

- PostgreSQL `project_files` is the metadata index and source of truth for path ↔ object mapping, SHA-256, size and timestamps. File bytes live in object storage behind a narrow `ObjectStorage` interface (put/get/delete/head, server-side only).
- Object keys are server-generated and tenant/project scoped (for example `org/<org_id>/project/<project_id>/blob/<sha256>`), never derived from user paths. Content-addressed keys allow deduplication while `UNIQUE(organization_id, object_key)` and RLS prevent cross-tenant references.
- Writes: validate path and size quota, compute SHA-256 server-side, write blob to object storage, then upsert metadata in an authorized tenant transaction. Use an outbox/pending-row or write-then-commit pattern so metadata and blobs reconcile; orphan cleanup is idempotent. Deletes remove metadata first and garbage-collect unreferenced blobs asynchronously (file deletes remove the blob after commit; project/organization deletes remove all project-file blobs best-effort after commit).
- Object storage credentials exist only in the control plane (and, if needed, a narrowly scoped worker role). Guests never receive storage credentials; file sync to/from a sandbox goes through the broker/guest protocol with per-sandbox scoped transfer tokens.
- Define size limits per file, per project and per organization; reject writes before storing blobs when quotas are exceeded.
- Reader/writer conflict handling: track `updated_at`/hash and reject stale writes with a conflict response; do not silently overwrite.

### 3.3 File explorer and editor UI

- Code Studio UI lives under the authenticated Next.js app shell, scoped to an active organization and project. Explorer lists project files from the metadata API (not from browser storage), supports create/rename/delete/move and shows quota and conflict errors.
- Editor: embed an in-repo editor component (for example CodeMirror 6 or Monaco — open decision) loaded client-side. Keep the initial editor text-focused; no server-side execution of language tooling in the web process.
- Save flow goes through the project file API; autosave is bounded and debounced, with explicit save-state feedback. Drafts remain local-only only if clearly marked as unsynced; server persistence is the project source of truth.
- Untrusted content rules: render text safely, no HTML preview of arbitrary files in the control-plane origin, no `dangerouslySetInnerHTML` on project content. Large/binary files are deferred or shown as metadata only.
- Explorer/editor work does not require a running sandbox; it is usable once project APIs and object storage exist.

### 3.4 Terminal broker

- Browser connects over an authenticated WebSocket (or streaming transport) to the **terminal broker**, not to a host or guest. The broker verifies session, organization membership and `terminal:connect`, then checks project/sandbox ownership and an active, unexpired lease.
- Broker obtains/attaches a sandbox through the internal provisioning API (`docs/sandbox/PROVISIONING_API.md`); if no sandbox is running, it requests one with `project_id`, profile, `ttl_seconds` and network policy via the control plane, never by calling a host manager directly from client code.
- Broker forwards an allowlisted terminal session contract to the sandbox worker/guest agent over an authenticated internal channel (workload identity/mTLS). The broker performs no shell parsing, command execution or file access on the web host.
- Enforce: per-session time limit (lease TTL), idle timeout, output byte cap, input rate cap, max concurrent sessions per user/project/organization, and clean close on logout/revocation/lease expiry or membership suspension. Resize/kill semantics belong to the guest protocol.
- Audit session start/end, sandbox create/destroy, denied authorization and quota rejections. Never log terminal input/output or credentials by default.

### 3.5 Preview proxy

- If preview execution is implemented, traffic must reach isolated services only through an **authenticated preview ingress/reverse proxy**. Privileged runtime interfaces are never exposed.
- Control plane issues short-lived, single-project scoped preview tokens/URLs bound to user, organization, project, sandbox and port; tokens are unguessable, expire quickly and are revoked on sandbox stop/destroy or membership change. Preview URLs do not grant access to the control plane session or cookies.
- Proxy validates token, tenant/project/sandbox/port assignment and expiry, strips hop-by-hop and platform headers, and forwards only to the assigned sandbox port. Default-deny for unlisted ports; no arbitrary host/port proxying (blocks SSRF to management network, metadata, LAN and other tenants).
- Enforce bandwidth/connection limits and per-tenant preview concurrency quotas. Gateway/proxy failure fails closed. Audit preview token issuance and denied proxy attempts (sampled/rate-limited metadata only).

### 3.6 Git integration

- Git runs inside the project sandbox via the guest agent/allowlisted task contract; the control plane never invokes Git or hooks on the web/API host.
- Phase 1 Git scope: repository init, status/diff, stage/commit, branch checkout, log, and clone/fetch/push to an operator-approved remote using short-lived, narrowly scoped credentials injected only into the sandbox for that operation (never committed, never placed in env/logs of the web process).
- Project source remains durable outside VM disks: commits are synced to object storage (or a managed bare repo) through the broker so VM loss does not lose work. Preserve `docs/sandbox/STORAGE.md` rule that VM snapshots are never the only copy.
- Destructive/outbound operations (force push, remote changes, branch deletion, credential use) require explicit authorization and audit; deployment/publication stays outside Phase 4.
- Git metadata API (`git:read`/`git:write`, ownership checks) is exposed through project-scoped routes backed by broker responses, with timeouts, output caps and cancellation.

### 3.7 Debugging (later)

- Deferred until terminal/preview broker, sandbox lifecycle and Git are stable. Debugging uses the same broker path: browser debugging protocol traffic → authenticated broker → guest agent/allowlisted debug adapter inside the sandbox.
- No debug adapter, language server or build tool executes in the Next.js process. Debug sessions inherit identical access controls: tenant check, `sandbox:connect`-level permission, time-limited lease, quotas, audit and forced teardown on revoke/sandbox destroy.
- Initial debugging scope is not committed; choose protocol, language coverage and whether it depends on guest images with debug tooling in a later ADR.

## 4. Access control, leases, audit and quotas

- **Tenant scoping:** every Code Studio resource belongs to an organization and project and is accessed only through authorized tenant transactions with RLS defense in depth. Cross-tenant IDs must return not-found/forbidden without revealing existence.
- **Time-limited access:** broker sessions, preview tokens, sandbox leases and scoped task credentials all carry explicit TTLs. Sandboxes have maximum lifetimes and idle teardown; leases are validated on every connect/renew and revoked on logout, session revocation, membership suspension or role downgrade.
- **Audit events (append-only `audit_logs`):** project/file create-update-delete and quota denials; sandbox requested/ready/stopped/failed/destroyed; terminal session start/end/denied; preview token issued/denied; Git commit/push/credential use; debug session start/end; permission or policy denials. Include actor, organization, project, resource, timestamp, result and correlation ID; exclude file contents, terminal I/O, tokens and secrets.
- **Quotas and limits:** enforce per-organization and per-project caps in the control plane and again in the host manager as backstop: max projects, max file size, total project storage bytes, max concurrent sandboxes, per-sandbox CPU/RAM/disk, terminal session count and output caps, preview concurrency/bandwidth, and request rate limits. Reject before provisioning when host capacity thresholds would be exceeded (`docs/sandbox/OVERVIEW.md`).

## 5. Phased dependency order

1. **Project APIs and authz extensions:** HTTP routes for org/project/membership plus Code Studio permission actions, audit helper, request validation. Prerequisite: existing auth/tenant foundation and membership services.
2. **File explorer and editor:** object storage adapter, file metadata/blob APIs with quota and conflict handling, explorer UI, editor and save flow. Does not depend on sandbox availability; replaces localStorage drafts for server-backed projects.
3. **Terminal and preview broker:** requires sandbox provisioning API + at least one validated sandbox worker path (Phase 2/S2–S3 prerequisites). Add lease/session model, internal broker-to-worker channel, preview ingress tokens, quotas and audit. Gate public/untrusted exposure on sandbox security tests.
4. **Git integration:** requires stable sandbox file sync, broker task contract and durable artifact/repo storage so source survives VM loss.
5. **Debugging:** requires stable terminal/preview broker, guest debug tooling and a separate design decision.

Each phase needs acceptance criteria in `docs/roadmap/TODO.md`, tests (unit + DB integration for authz/RLS/quotas, sandbox isolation tests where relevant), docs/ADR updates, and evidence before DONE. Project drafts remain as-is until step 2 lands.

## 6. Open decisions

- Object storage provider, encryption/key management, bucket layout and lifecycle/retention rules; whether blobs are content-addressed globally or per project.
- File synchronization model between object storage and running sandboxes (full sync vs. incremental/watch; conflict resolution and offline sandbox behavior).
- Identity/permissions mapping for Code Studio actions (owner/admin/member defaults; whether members may push or open terminals).
- Terminal broker deployment/transport: route through existing Next.js server vs. a separate broker service, WebSocket hosting, backpressure and reconnect semantics.
- Preview proxy implementation and hostname/TLS/cookie isolation; token format and max TTL.
- Sandbox lifecycle policy for Code Studio (auto-start on terminal/preview, idle timeout, max TTL, concurrency quotas per tenant/project).
- Editor component selection (CodeMirror vs. Monaco), language tooling boundary and licensing/bundle-size impact.
- Git remote model (external provider vs. self-hosted bare repos), credential delegation mechanism and sync/backup strategy.
- Debugging protocol/language scope and whether it requires a new guest image profile.

## 7. Out of scope (Phase 4 initial plan)

- Executing any untrusted code, package managers, builds, tests, language servers or Git in the Next.js web/API process.
- Managed/metered sandbox providers and multi-host scheduling/clustering beyond the registered-host abstraction.
- Exposing privileged runtime APIs, host shell, host filesystem, management network or platform secrets to tenants or guests.
- Collaborative multi-cursor editing, full IDE extension marketplace, arbitrary port/network exposure, unrestricted egress, and public preview URLs without authentication.
- Autonomous deployment, production publishing, billing/metered usage enforcement and Phase 5 agent tools / approvals (which will consume these broker APIs later).
- Migration/import of existing localStorage project drafts (can be a follow-up after server project persistence).
