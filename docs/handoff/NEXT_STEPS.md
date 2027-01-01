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
9. Keep CI on `main` green. The durable workflow queue is merged in PR #4; CI passed on `b047e67`.
10. Continue Phase 6 (APP-001): natural-language app plans and reviewable file diffs can be added as a separate authoring step. Do not build or run generated code until a sandbox approach is explicitly selected and its isolation, network, resource-limit and recovery gates pass. Firecracker/KVM and a jailer are possible future options, not required gates. DEP-001 additionally requires an approved deployment target, immutable release records, approval-gated publication and verified rollback.
11. Keep development and verification at $0 billing. Codespaces is allowed only within confirmed included free compute/storage allowance; do not incur paid overages, add-ons or promotional-credit-backed charges. The local E2B Embed WSL2 PoC passed its smoke test with usage reporting disabled, 1 GiB hugepages and a one-sandbox limit; a detached WSL client currently keeps the stack available, but the idle-timeout behavior remains open (DEV-002). Its privileged Compose setup still changes host kernel/network settings and is not a production-like host; paid E2B/Daytona remains outside the development path.
12. No sandbox runtime or host is selected. Treat Firecracker/KVM and a jailer as possible future options only; do not expand the prototype. Do not treat Codespaces as a tenant sandbox. Evaluate AWS Free Tier only after confirming account/region/instance zero-charge eligibility and compatibility with a future selected runtime (DEV-004); do not launch an instance before then.
13. For DEV-003, first confirm the Codespaces free compute/storage allowance and $0 spending limit in the GitHub account. Then create a Codespace using `.devcontainer/devcontainer.json`, run the documented code checks, and stop/delete it. Do not launch if billing protection is uncertain.

## Workflow execution (WF-001)
- PR #4 is merged to `main`; CI on `b047e67` passed lint, typecheck, unit tests, integration tests and build. It contains migration `0008`, the durable queue store, a standalone worker, and typed enqueue helpers for `repository.health` and `repository.verify`.
- Before running `npm run worker:workflows`, verify whether migration `0008` is applied; apply `npm run db:migrate` if it is not. The worker currently handles repository health and fixed lint/typecheck/test/build checks in its own trusted checkout. It must not execute scripts from untrusted project checkouts or accept arbitrary command payloads.
- Remaining WF-001 work: recurring schedules; agent-run integration after AG-001 execution and authorization/persistence/quota work; safe research/improvement proposal handlers that create reviewable artifacts without executing generated code; and task-specific integration tests. General dispatch is already handler-based, but there are not yet generic tenant task APIs or handlers for every requested task category.
- The worker has not been deployed or started. It needs an always-on host with Node/PostgreSQL connectivity; logging out of the browser/computer does not keep a local process alive, and a powered-off workstation cannot run jobs.

## Local database operations
- Default local database is Forge's separate `forge_ai_studio` database on E2B PostgreSQL 18.7 at `127.0.0.1:55433`; migrations through `0007` are applied. WSL 3.0.5 stopped Ubuntu after about 75 seconds idle despite the configured 24-hour timeout. If WSL was shut down, start E2B with `wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait`, then verify `docker ps` inside Ubuntu and run `npm run db:ensure-runtime-role`.
- Run DB integration tests with `npm run test:integration` and `.env`; provide a private `TEST_ADMIN_DATABASE_URL` for test fixture setup/cleanup when the migration role cannot bypass forced RLS. Runtime assertions continue to use `forge_app`. CI remains PostgreSQL 17.
- Run `npm run db:cleanup-auth` periodically (or before tests) to remove expired/revoked sessions and stale rate-limit rows.
- Windows PostgreSQL services remain on `5432` and `5433`; pgAdmin connects to Forge's E2B database at `127.0.0.1:55433`. The repository's PostgreSQL 17 container is opt-in via profile `standalone-db` on port `55432`.

## Possible future sandbox evaluation
1. No sandbox runtime or host has been selected. These are not immediate prerequisites for current development.
2. Docker Desktop is stopped; `.wslconfig` now caps WSL2 at 12 GB and sets a 24-hour idle timeout. Keep an eye on host memory during local development.
3. Confirm backups/recovery media and review disk layout before any future OS or partition changes.
4. Sandbox host selection and implementation are deferred. If product requirements later call for running untrusted code, evaluate isolation approaches—including but not limited to Firecracker/KVM—against security, operational and $0/free-tier constraints before choosing a host.
5. Existing WSL2 microVM and E2B work is exploratory evidence only; it does not establish a product isolation path.
6. Do not integrate the prototype host-manager API, storage/network managers or reconciliation into product execution until a future sandbox design is approved.
7. Before any public multi-tenant execution, validate the selected design's network policy, quotas, audit, crash/recovery behavior and adversarial isolation on its supported environment.

Do not start public multi-tenant sandbox execution before security and isolation tests pass.
