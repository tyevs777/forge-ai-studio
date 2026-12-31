# Database Schema — Initial Implemented Foundation

PostgreSQL is the source of truth. Versioned migrations are in `migrations/` (`0001` identity/tenancy/projects, `0002` local auth sessions, `0003` auth rate limits, `0004` organization owner guard, `0005` organization member read policy, `0006` AI usage events, `0007` agent definitions). Apply them with `npm run db:migrate` after configuring `MIGRATION_DATABASE_URL` (and `DATABASE_URL` for the runtime pool).

## Tables
- `users`: internal identity principals; email uniqueness is case-insensitive.
- `identity_accounts`: provider + provider subject mapping to an internal user.
- `organizations`: tenant records.
- `organization_memberships`: owner/admin/member roles and invited/active/suspended states.
- `projects`: tenant-owned project metadata.
- `project_files`: tenant/project-scoped object keys, SHA-256 hashes and sizes; file bodies are not stored in PostgreSQL.
- `audit_logs`: append-oriented organization audit events.
- `auth_sessions`: server-side session validation/revocation records.
- `auth_rate_limits`: fixed-window login/registration rate-limit counters keyed by sha256 hash.
- `ai_usage_events`: tenant/project/actor-scoped AI request metering (provider, model, status `completed`/`failed`/`cancelled`, token counts, duration); metadata only, never prompts or file contents.
- `agent_definitions` (`0007`): tenant-scoped agent records (name unique per organization, description, system prompt, status `draft`/`active`/`archived`, tool allowlist of at most 16 catalog tool IDs, optional model); rows are tenant-isolated under forced RLS and managed only through authorized tenant transactions with `agent:read`/`agent:manage` permissions.

## Ownership invariant
- `organization_memberships_require_owner` is a deferred constraint trigger enforcing that every existing organization has at least one `active` owner at transaction commit. It allows atomic two-step ownership transfer and organization cascade deletion.
- Membership store operations lock the organization row (`FOR UPDATE`) to serialize management changes and reject direct owner removal/demotion; ownership changes go through `transferOrganizationOwnership`.

## Tenant isolation
RLS is enabled and forced on organizations, memberships, projects, project_files, audit_logs, ai_usage_events and agent_definitions. Policies read transaction-local settings:
- `app.current_user_id` allows the current user to discover only their own membership rows, and (via `organizations_member_read` added in `0005`) to read organizations where they hold an active membership without setting tenant context.
- `app.current_organization_id` scopes tenant records and tenant writes.

Use `withAuthorizedTenantTransaction` (or `authorizeOrganizationAction` for non-transaction checks) so active membership and role are resolved from trusted server-side user IDs before tenant data access. Raw `withTenantTransaction` is only for bootstrap paths such as organization creation; `withUserTransaction` sets only `app.current_user_id` for the authenticated user's organization listing.

The application database role must not be a superuser, table owner or have BYPASSRLS. Use a separate migration owner and a least-privileged runtime role. RLS is defense in depth and does not replace application authorization.

## Migrations
The migration runner serializes concurrent runs with a PostgreSQL advisory lock and records SHA-256 checksums. Applied migrations are immutable; create a new numbered migration for changes. Migrations are transactional.

## Local verification (2026-12-31)
- Docker Compose runs `postgres:17-alpine` as `forge-ai-studio-postgres` on `127.0.0.1:55432` with migration owner `forge_migrator` and runtime role `forge_app` created by `docker/postgres/init/01-create-runtime-role.sh`.
- Migrations `0001`–`0006` are applied; rerunning `npm run db:migrate` reports `SKIP` for each with checksum verification.
- `forge_app` connects over TCP and is not a superuser and has no `BYPASSRLS`; querying `organizations` without user or tenant context returns 0 rows.
- Local Windows PostgreSQL 19 (port `5433`) and pgAdmin 4 are installed separately; the repository database remains the Docker instance on `55432`.
- Current DB integration suite: 36 verified tests plus 4 written agent-definition tests (`tests/integration/agent-definitions.test.ts`) that are pending until Docker is running again; the expected total once executed is 40 (`npm run test:integration`).

## Current limitations
An automated end-to-end live auth flow and live HTTP route tests have not been added yet. Organization lifecycle, project CRUD, file-content and AI chat routes exist under `/api/organizations` and `/api/projects`; membership/ownership management is API-only (no browser UI) and pending invitation tokens are not implemented. `ai_usage_events` has no read/query API yet. Project-file rows store metadata only; UTF-8 text file bodies live in local object storage (`OBJECT_STORAGE_DIR`, default `.data/object-storage`) and are verified by SHA-256 on read. Deleting a project/organization cascades metadata rows and removes object blobs best-effort via `blob-cleanup-ops.ts`; failed blob deletes/crashes can leave orphans without a background sweep.
