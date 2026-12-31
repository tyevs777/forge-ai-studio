# Next Steps

## Platform foundation and Code Studio
1. Resolve remaining identity provider, MFA, recovery, session and Code Studio sandbox permission mapping decisions.
2. Verify register/login/logout end-to-end against the local Docker PostgreSQL instance and add an automated integration test; add live HTTP route tests for `/api/organizations`, `/api/projects` and file-content routes.
3. Add organization/membership management UI (members, roles, ownership transfer) and decide whether to add pending invitation tokens/expiry, member self-leave and project rename/archive UI; slide-over or inline member management can reuse existing APIs.
4. Add a background orphan-blob reconciliation sweep (project/organization deletion now cleans up blobs best-effort under a row lock) and content-addressed blob deduplication/reference counting if desired; keep the local adapter for development and define a production object-storage provider/encryption/lifecycle ADR.
5. Decide whether to replace or link browser-only project drafts (`localStorage`) to server-backed projects in `/studio`; add richer editor features (rename/move file, binary/large-file metadata view, CodeMirror/Monaco decision) as needed.
6. Continue Phase 5 (AG-001): dependencies are installed and lint/typecheck/unit tests/build already pass; once Docker Desktop is running again, apply `npm run db:migrate` (applies `0007`) and run `npm run test:integration` including `tests/integration/agent-definitions.test.ts`; then wire agent system prompts and tool allowlists into the AI chat route, add an allowlisted server-side tool execution loop with per-tool permission checks, per-organization AI rate limits/token quotas, conversation persistence and an agent management UI; then continue with WF-001 durable workflow execution.
7. Terminal broker, preview proxy and Git integration (IDE-002/IDE-003) only after sandbox prerequisites are proven; debugging remains deferred.
8. Schedule `npm run db:cleanup-auth` (cron/host job) and document retention expectations.
9. Keep CI on `main` green; the PostgreSQL service, runtime-role setup and integration-test steps passed remotely in run `52898493211` on `7d59704` (and `52898154598` on `80eafa9`). Watch the CI run for the pushed agent-slice commits `1737c6c`/`0a8c78d` and any later commits.

## Local database operations
- Docker Desktop and WSL are currently shut down on this host; start Docker Desktop first, then run `docker compose up -d` to bring `forge-ai-studio-postgres` back on `127.0.0.1:55432`; confirm with `docker compose ps` and `npm run db:migrate`. For existing volumes missing the runtime role, run `npm run db:ensure-runtime-role`.
- Run DB integration tests with `npm run test:integration` (requires `.env` and the running Docker database).
- Run `npm run db:cleanup-auth` periodically (or before tests) to remove expired/revoked sessions and stale rate-limit rows.
- Local Windows PostgreSQL 19 (port 5433) and pgAdmin 4 are installed separately; pgAdmin connects to the Docker database using host `127.0.0.1`, port `55432`, database `forge_ai_studio`, and the `forge_app` or `forge_migrator` credentials from `.env`.

## Sandbox prerequisites
1. WSL2 Ubuntu `/dev/kvm` access is verified: `tyler` belongs to `kvm`, and read/write checks pass.
2. Close Docker Desktop and other memory consumers before VM tests; consider a `.wslconfig` memory cap suited to the 16 GB host.
3. Confirm backups/recovery media and review disk layout before OS or partition changes.
4. Choose the standalone Linux host path; prefer a separate physical drive or dedicated Linux host. WSL2 nested KVM is available for initial Firecracker validation but is not the production-like host.
5. Keep WSL2 limited to validation: snapshots are the recovery mechanism. Revisit a supported standalone Linux host before claiming production-like jailer isolation.
6. Integrate S2 reconciliation and internal API with real host-manager orchestration, storage/network managers, and durable state.
7. Exercise S3 policy on a supported standalone Linux/KVM host before public multi-tenant use; WSL2 nested KVM remains validation-only. Complete privileged nftables application, namespace/TAP integration, quotas, audit plumbing, crash/recovery tests, and adversarial isolation tests before public use.

Do not start public multi-tenant sandbox execution before security and isolation tests pass.
