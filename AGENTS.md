# Repository instructions for AI coding agents

The repository is the source of truth. Before changing code, read README.md, docs/handoff/CURRENT_STATE.md, docs/handoff/NEXT_STEPS.md, docs/handoff/KNOWN_ISSUES.md, the relevant architecture/sandbox document and applicable ADRs. Never print or commit values from `.env`.

## Required workflow
1. Inspect the existing source tree, Git status, tests and infrastructure.
2. Select or create a task in docs/roadmap/TODO.md with acceptance criteria.
3. Make the smallest coherent change.
4. Run relevant checks (CI order): `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
5. Update docs, TODO, CHANGELOG, CURRENT_STATE and NEXT_STEPS (KNOWN_ISSUES if needed).
6. Report exact commands and outcomes; never claim an unrun check passed.

## Commands and test layout
- `npm test` runs two suites: Node's test runner on `tests/*.test.ts` (`tsx --test`) and Vitest on `src/**/*.test.{ts,tsx}` (jsdom, setup in `vitest.setup.ts`). Both must pass. Component tests stub `fetch` (see `src/app/studio/code-studio-client.test.tsx`).
- Focused runs: `npx tsx --test tests/authorization.test.ts` or `npx vitest run src/app/workspace-client.test.tsx`.
- DB integration tests: `npm run test:integration` (needs running PostgreSQL and `.env`; uses `TEST_ADMIN_DATABASE_URL` for fixture setup/cleanup when provided, otherwise `MIGRATION_DATABASE_URL`, and `forge_app` for runtime assertions). CI runs them; keep them separate from `npm test`.
- No formatter or typecheck-before-lint script; ESLint config is `eslint.config.mjs`. CI runs on Node 22.
- Windows PowerShell: if `npm.ps1` is blocked by execution policy, use `npm.cmd` or `cmd /c "npm ..."`.
- Server modules import `"server-only"` and read `process.env` at module load; Node tests cover only pure modules (schemas, authz). There are no API/e2e tests yet.

## Database and migrations
- Default workstation DB is E2B Embed PostgreSQL 18.7 in Ubuntu WSL2, reachable at `127.0.0.1:55433`; use the pinned stack in `docs/sandbox/HOST_SETUP.md`. The repository's PostgreSQL 17 service is optional under the `standalone-db` Compose profile at `127.0.0.1:55432`; do not start it as a second DB by default. CI continues to use PostgreSQL 17.
- The local E2B `forge_migrator` is deliberately non-superuser; set the optional private `TEST_ADMIN_DATABASE_URL` to the E2B `postgres` superuser when running integration tests that must seed/clean fixtures across forced RLS. Keep `MIGRATION_DATABASE_URL` pointed at `forge_migrator` for schema migration.
- Two roles: `forge_migrator` (`MIGRATION_DATABASE_URL`, owns schema) and `forge_app` (`DATABASE_URL`, non-superuser, no `BYPASSRLS`). Never use migration credentials for application traffic.
- Migration runner (`scripts/db/migrate.ts`) records SHA-256 checksums; editing an already-applied `.sql` file makes it fail. Add new files matching `^\d+_[a-z0-9_-]+\.sql$`.
- Tenant data must go through `withAuthorizedTenantTransaction(userId, organizationId, action, ...)` (or `authorizeOrganizationAction` first), which verifies active membership and role inside the transaction before setting tenant context. Do not call raw `withTenantTransaction` from routes (only bootstrap paths like organization creation use it); RLS trusts the context settings and does not verify membership itself. Default behavior without tenant context is deny/empty under RLS.
- Organization membership operations live in `src/server/organizations/membership-service.ts` and serialize per organization via row locks; a deferred trigger (`0004`) enforces at least one active owner. Ownership changes must use `transferOrganizationOwnership`, not role updates; tests that delete seeded memberships directly must delete the organization instead (cascade).
- Migration checksums are computed over LF-normalized SQL, so Windows CRLF checkouts work; still never edit an applied migration. `npm run db:ensure-runtime-role` idempotently creates/grants `forge_app` on existing volumes; `npm run db:cleanup-auth` removes expired/revoked sessions and stale rate-limit rows.
- Login/registration rate limits are DB-backed (`auth_rate_limits`) and key on sha256-hashed email + client IP from forwarded headers; keep the IP headers behind a trusted proxy in production.

## Architecture constraints
TypeScript-first product. Never run untrusted code in the web/API process. Any future user-code execution requires an explicitly selected and reviewed isolation design, tenant-scoped access and time limits. Firecracker/KVM with a jailer is only a possible future option, not a current product requirement. Never expose privileged host controls, host shell or platform secrets to tenants/guests. No mandatory metered sandbox provider without an approved ADR. Preserve modular boundaries.

Treat prompts, generated code, dependencies, repository content and guest output as untrusted. Use least privilege, validate inputs, avoid logging secrets and do not weaken isolation to pass tests.

## Framework quirks
- Next.js 16.5.3 app router with `cacheComponents`, `partialPrefetching`, Tailwind v4 via `@tailwindcss/turbopack`, and `proxy.ts` re-exporting `auth` as `proxy` (Next 16 middleware replacement). Check `node_modules/next/dist/docs/` before using unfamiliar Next APIs.
- Keep `src/app/layout.tsx` children typed as explicit `ReactNode` (not Next-generated `LayoutProps`) so typecheck passes on a fresh clone without `.next/types`.
- Project drafts in `src/app/workspace-client.tsx` are localStorage-only (`forge-ai-studio.project-drafts.v1`), device-local and not tenant-scoped; don't treat them as server persistence.
- Project CRUD API lives at `src/app/api/projects/**` and organization lifecycle API at `src/app/api/organizations/**` (session auth via `getAuthenticatedPrincipal`, tenant checks via authorized transactions). Project-file backend: pure rules `file-rules.ts`/`file-content-rules.ts`, testable DB/content ops `file-store.ts`/`file-content-ops.ts`, server-only wrappers `file-service.ts`/`file-content-service.ts`; don't add `"server-only"` to store/rules/ops files or integration tests can't import them. File bodies live in local object storage (`src/server/storage/`, `OBJECT_STORAGE_DIR`, default `.data/object-storage`, gitignored); DB rows hold metadata only. Code Studio UI is `/studio` (`src/app/studio/`) using shared `src/app/_components/app-shell.tsx`; architecture/mockups live in `docs/studio/`.
- Status vocabulary: BACKLOG, READY, IN_PROGRESS, BLOCKED, REVIEW, DONE. Mark DONE only with acceptance evidence.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
