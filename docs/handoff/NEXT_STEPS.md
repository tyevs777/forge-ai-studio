# Next Steps

## Platform foundation and Code Studio
1. Resolve remaining identity provider, MFA, recovery, session and Code Studio sandbox permission mapping decisions.
2. Verify register/login/logout end-to-end against the local E2B PostgreSQL database and add an automated integration test; add live HTTP route tests for `/api/organizations`, `/api/projects` and file-content routes.
3. Add organization/membership management UI (members, roles, ownership transfer) and decide whether to add pending invitation tokens/expiry, member self-leave and project rename/archive UI; slide-over or inline member management can reuse existing APIs.
4. Add a background orphan-blob reconciliation sweep (project/organization deletion now cleans up blobs best-effort under a row lock) and content-addressed blob deduplication/reference counting if desired; keep the local adapter for development and define a production object-storage provider/encryption/lifecycle ADR.
5. Decide whether to replace or link browser-only project drafts (`localStorage`) to server-backed projects in `/studio`; add richer editor features (rename/move file, binary/large-file metadata view, CodeMirror/Monaco decision) as needed.
6. Continue Phase 5 (AG-001): agent definitions and allowlists exist, but execution is not implemented. Add tenant-authorized agent run records, conversation persistence, org-level AI quotas, and a bounded server-side tool loop. Each tool must re-check the actor's organization permission at execution time; never trust a queued payload's claimed user, org, agent status or tool allowlist. Keep generated code execution outside this loop until sandbox security gates pass.
7. Terminal broker, preview proxy and Git integration (IDE-002/IDE-003) only after sandbox prerequisites are proven; debugging remains deferred.
8. Schedule `npm run db:cleanup-auth` (cron/host job) and document retention expectations.
9. Keep CI on `main` green. Changes on `feat/durable-workflow-queue` are tracked separately in draft PR #4; do not treat the branch as merged.
10. Continue Phase 6 (APP-001): natural-language app plans and reviewable file diffs can be added as a separate authoring step, but do not build or run generated code until Firecracker jailer, network, resource-limit and recovery gates pass on a supported Linux/KVM host. DEP-001 additionally requires an approved deployment target, immutable release records, approval-gated publication and verified rollback.
11. Keep development and verification at $0 incremental external spend: prefer local open-source tools and existing hardware; do not depend on paid E2B/Daytona services, paid APIs or promotional credits. The local E2B Embed WSL2 PoC passed its smoke test with usage reporting disabled, 1 GiB hugepages and a one-sandbox limit; a detached WSL client currently keeps the stack available, but the idle-timeout behavior remains open (DEV-002). Its privileged Compose setup still changes host kernel/network settings and is not a production-like host; Daytona BYOC remains outside the free development path.

## Workflow execution (WF-001)
- Draft PR #4 on `feat/durable-workflow-queue` contains migration `0008`, the durable queue store, a standalone worker, and typed enqueue helpers for `repository.health` and `repository.verify`. CI for the worker extension passed lint, typecheck, unit tests, integration tests and build before the latest enqueue-helper commits; rerun CI after those commits.
- After review/merge, apply `npm run db:migrate`; then run `npm run worker:workflows` on an always-on host. The worker currently handles repository health and fixed lint/typecheck/test/build checks in its own trusted checkout. It must not execute scripts from untrusted project checkouts or accept arbitrary command payloads.
- Remaining WF-001 work: recurring schedules; agent-run integration after AG-001 execution and authorization/persistence/quota work; safe research/improvement proposal handlers that create reviewable artifacts without executing generated code; and task-specific integration tests. General dispatch is already handler-based, but there are not yet generic tenant task APIs or handlers for every requested task category.
- The worker has not been deployed or started and migration `0008` has not been applied to the user's database. It needs an always-on host with Node/PostgreSQL connectivity; logging out of the browser/computer does not keep a local process alive, and a powered-off workstation cannot run jobs.

## Local database operations
- Default local database is Forge's separate `forge_ai_studio` database on E2B PostgreSQL 18.7 at `127.0.0.1:55433`; migrations through `0007` are applied. WSL 3.0.5 stopped Ubuntu after about 75 seconds idle despite the configured 24-hour timeout. If WSL was shut down, start E2B with `wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait`, then verify `docker ps` inside Ubuntu and run `npm run db:ensure-runtime-role`.
- Run DB integration tests with `npm run test:integration` and `.env`; provide a private `TEST_ADMIN_DATABASE_URL` for test fixture setup/cleanup when the migration role cannot bypass forced RLS. Runtime assertions continue to use `forge_app`. CI remains PostgreSQL 17.
- Run `npm run db:cleanup-auth` periodically (or before tests) to remove expired/revoked sessions and stale rate-limit rows.
- Windows PostgreSQL services remain on `5432` and `5433`; pgAdmin connects to Forge's E2B database at `127.0.0.1:55433`. The repository's PostgreSQL 17 container is opt-in via profile `standalone-db` on port `55432`.

## Sandbox prerequisites
1. WSL2 Ubuntu `/dev/kvm` access is verified: `tyler` belongs to `kvm`, and read/write checks pass.
2. Docker Desktop is stopped; `.wslconfig` now caps WSL2 at 12 GB and sets a 24-hour idle timeout. Keep an eye on host memory before Firecracker experiments.
3. Confirm backups/recovery media and review disk layout before OS or partition changes.
4. Choose the standalone Linux host path; prefer a separate physical drive or dedicated Linux host. WSL2 nested KVM is available for initial Firecracker validation but is not the production-like host.
5. Keep WSL2 limited to validation: snapshots are the recovery mechanism. The E2B stack's smoke test does not validate this repository's Firecracker jailer, host manager or privileged isolation path; revisit a supported standalone Linux host before claiming production-like isolation.
6. Integrate S2 reconciliation and internal API with real host-manager orchestration, storage/network managers, and durable state.
7. Exercise S3 policy on a supported standalone Linux/KVM host before public multi-tenant use; WSL2 nested KVM remains validation-only. Complete privileged nftables application, namespace/TAP integration, quotas, audit plumbing, crash/recovery tests, and adversarial isolation tests before public use.

Do not start public multi-tenant sandbox execution before security and isolation tests pass.
