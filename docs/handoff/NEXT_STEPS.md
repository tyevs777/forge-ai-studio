# Next Steps

## Platform foundation and Code Studio
0. Continue SBOX-001 and Agent Template Add-on Milestone A: add cursor pagination and route-level registry API tests, then integrate only a trusted published Docker-compatible digest into sandbox provisioning. Implement the image build/publish pipeline before any version can leave draft; keep template commands and customer images out of the web/control plane. Metrics are available; authenticated preview, project-file workspace sync, storage quotas and expiry cleanup remain future work.
0a. Agent Template Add-on: create the OCI image factory and reproducible Debian 13 Base/Python images; validate the real images with Docker; add SBOM, vulnerability scanning, provenance, registry digest verification and retention before enabling publication.
0b. Agent Template Add-on: implement persistent workspace preparation, worker-side initialization, agent-runtime contract/readiness, and runtime compatibility attestations. Do not advertise Kata compatibility until a real Debian 13 KVM worker validates the exact image/runtime combination.
1. Resolve remaining identity provider, MFA, recovery, session and Code Studio sandbox permission mapping decisions.
2. Verify register/login/logout end-to-end against the local E2B PostgreSQL database and add an automated integration test; add live HTTP route tests for `/api/organizations`, `/api/projects` and file-content routes.
3. Add organization/membership management UI (members, roles, ownership transfer) and decide whether to add pending invitation tokens/expiry, member self-leave and project rename/archive UI; slide-over or inline member management can reuse existing APIs.
4. Add a background orphan-blob reconciliation sweep (project/organization deletion now cleans up blobs best-effort under a row lock) and content-addressed blob deduplication/reference counting if desired; keep the local adapter for development and define a production object-storage provider/encryption/lifecycle ADR.
5. Decide whether to replace or link browser-only project drafts (`localStorage`) to server-backed projects in `/studio`; add richer editor features (rename/move file, binary/large-file metadata view, CodeMirror/Monaco decision) as needed.
6. Continue Phase 5 (AG-001): agent definitions and allowlists exist, but execution is not implemented. Add tenant-authorized agent run records, conversation persistence, org-level AI quotas, and a bounded server-side tool loop. Each tool must re-check the actor's organization permission at execution time; never trust a queued payload's claimed user, org, agent status or tool allowlist. Keep generated code execution outside this loop until sandbox security gates pass.
7. Terminal broker, preview proxy and Git integration (IDE-002/IDE-003) only after sandbox prerequisites are proven; debugging remains deferred.
8. Schedule `npm run db:cleanup-auth` (cron/host job) and document retention expectations.
9. Keep CI on `main` green. PR #4 has merged the durable workflow queue foundation; migration and deployment remain separate operational steps.
10. Continue Phase 6 (APP-001): APP-001b now provides bounded review-only app-change proposals and explicit apply through project file APIs. Keep build, test and execution disabled until Firecracker jailer, network, resource-limit and recovery gates pass on a supported Linux/KVM host. DEP-001 additionally requires an approved deployment target, immutable release records, approval-gated publication and verified rollback.
11. Keep development and verification at $0 incremental external spend: prefer local open-source tools and existing hardware; do not depend on paid E2B/Daytona services, paid APIs or promotional credits. The local E2B Embed WSL2 PoC passed its smoke test with usage reporting disabled, 1 GiB hugepages and a one-sandbox limit; a detached WSL client currently keeps the stack available, but the idle-timeout behavior remains open (DEV-002). Its privileged Compose setup still changes host kernel/network settings and is not a production-like host; Daytona BYOC remains outside the free development path.

## Codespaces cleanup
- The temporary setup in this Codespace was cleaned: generated `.env` and AWS CLI profile, `node_modules`, the temporary Node 22/nvm installation, Docker Compose v2 package, and the standalone PostgreSQL container and volume were removed. AWS Toolkit setup was stopped.
- The user subsequently deleted the Codespace. No Codespaces cleanup remains outstanding.

## Workflow execution (WF-001)
- PR #4 is merged and `main` now contains migration `0008`, the durable queue store, a standalone worker, and typed enqueue helpers for `repository.health` and `repository.verify`. Local lint, typecheck, 79 unit/component tests and production build pass; database integration and migration application require private DB configuration.
- Apply `npm run db:migrate` with `MIGRATION_DATABASE_URL` configured, then run `npm run worker:workflows` on an always-on host. The worker currently handles repository health and fixed lint/typecheck/test/build checks in its own trusted checkout. It must not execute scripts from untrusted project checkouts or accept arbitrary command payloads.
- Remaining WF-001 work: recurring schedules; agent-run integration after AG-001 execution and authorization/persistence/quota work; safe research/improvement proposal handlers that create reviewable artifacts without executing generated code; and task-specific integration tests. General dispatch is already handler-based, but there are not yet generic tenant task APIs or handlers for every requested task category.
- The worker has not been deployed or started and migration `0008` has not been applied to the user's database. It needs an always-on host with Node/PostgreSQL connectivity; logging out of the browser/computer does not keep a local process alive, and a powered-off workstation cannot run jobs.

## Local database operations
- Default local database is Forge's separate `forge_ai_studio` database on E2B PostgreSQL 18.7 at `127.0.0.1:55433`; migrations through `0007` are applied. WSL 3.0.5 stopped Ubuntu after about 75 seconds idle despite the configured 24-hour timeout. If WSL was shut down, start E2B with `wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait`, then verify `docker ps` inside Ubuntu and run `npm run db:ensure-runtime-role`.
- Run DB integration tests with `npm run test:integration` and `.env`; provide a private `TEST_ADMIN_DATABASE_URL` for test fixture setup/cleanup when the migration role cannot bypass forced RLS. Runtime assertions continue to use `forge_app`. CI remains PostgreSQL 17.
- Run `npm run db:cleanup-auth` periodically (or before tests) to remove expired/revoked sessions and stale rate-limit rows.
- Windows PostgreSQL services remain on `5432` and `5433`; pgAdmin connects to Forge's E2B database at `127.0.0.1:55433`. The repository's PostgreSQL 17 container is opt-in via profile `standalone-db` on port `55432`.

## Sandbox prerequisites
1. WSL2 Ubuntu `/dev/kvm` access remains verified, but direct jailer access is blocked there; keep WSL2 validation-only.
2. The EC2 `m7i-flex.large` in `us-east-2` (Amazon Linux 2023) passed a jailed one-VM, no-network smoke test with cgroup v2 CPU/memory/process limits. Firecracker v1.19.0 and jailer are installed, and KVM access is restricted to `root:kvm` mode `0660`.
3. The EC2 usage is currently covered by user-confirmed AWS credits. Credits do not satisfy the project's $0 incremental external-spend requirement; verify remaining coverage and do not treat the host as a free-tier entitlement.
4. Integrate S2 reconciliation and the internal API with real host-manager orchestration, storage/network managers, and durable state. Define resource profiles and ensure per-VM UID/GID allocation is unique beyond the single smoke-test account.
5. Exercise default-deny nftables, guest-to-host/private-network blocking, namespace/TAP policy, cgroup/disk quotas, audit plumbing, crash cleanup, backup recovery and adversarial isolation on the EC2 host.
6. The smoke test used an official Firecracker CI kernel/rootfs; it did not establish pinned image provenance/signing or safe image lifecycle. Add that before production-like use.
7. Do not run untrusted project/customer code or enable public multi-tenant sandbox execution until all isolation and recovery gates pass.

8. Reconcile the legacy Firecracker-first ADR and sandbox operations documents with the active assignment's Debian 13/containerd/Kata production target before beginning Kata worker implementation.

Do not start public multi-tenant sandbox execution before security and isolation tests pass.
