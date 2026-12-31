# Universal AI Handoff Prompt

Continue Forge AI Studio using this repository as the source of truth; prior AI chat history is not required.

Read `README.md`, `AGENTS.md`, `docs/handoff/CURRENT_STATE.md`, `docs/handoff/NEXT_STEPS.md`, `docs/handoff/KNOWN_ISSUES.md`, `docs/PROJECT_OVERVIEW.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/roadmap/ROADMAP.md`, `docs/roadmap/TODO.md`, `docs/sandbox/HOST_SETUP.md`, the relevant sandbox docs and ADRs. Inspect source tree, Git status/log, migrations, tests, `.env.example`, `docker-compose.yml` and local infrastructure; report discrepancies before changing code. Never print or commit values from `.env`.

## Non-negotiables
All-in-one studio for developers and nontechnical creators; Windows workstation and Linux/KVM Firecracker host; one self-operated host initially; Firecracker jailer and layered isolation; Rust host manager/guest agent; TypeScript product; never execute untrusted code in the web/API process; no mandatory metered sandbox dependency without an ADR; preserve user-owned portable code; treat prompts, generated code, dependencies and guest output as untrusted.

## Current snapshot (2026-12-31)
- Next.js 16.5.3 / React 19 / TypeScript app with hardened device-local project drafts, Auth.js credentials foundation, versioned PostgreSQL schema (`0001`–`0006`), RLS policies, tenant authorization wrappers, organization lifecycle/project/file-content/AI-chat APIs, Code Studio at `/studio` (organization/project picker, file explorer, text editor with optimistic-concurrency saves, and an `AiChatPanel` that streams responses, attaches the open file, replays recent history and supports cancel), and a provider-neutral streaming AI gateway (`POST /api/projects/[projectId]/ai/chat`) with bounded project context, tool-call events, `ai_usage_events` metering and `ai.chat.*` audit events. Server-side tool execution loop, AI quotas/rate limits and live provider tests are not implemented yet; provider env (`AI_PROVIDER=openai-compatible`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, optional `AI_TIMEOUT_MS`) fails closed with 503 when unset.
- Project file content is stored through a local filesystem `ObjectStorage` adapter under `OBJECT_STORAGE_DIR` (default `.data/object-storage`, gitignored); `project_files` metadata, audit events and RLS remain in PostgreSQL. Text-only limits: 512 KiB/file, 8 MiB/project, 200 files/project. Deleting a file, project or organization removes blobs best-effort (no background orphan reconciliation sweep yet).
- Local Docker PostgreSQL: `docker compose up -d` -> `forge-ai-studio-postgres` (`postgres:17-alpine`) on `127.0.0.1:55432`, `forge_migrator` owner and least-privileged `forge_app` runtime role. Migrations `0001`–`0006` applied and verified locally; `npm run db:migrate` skips them with checksums.
- Windows host also has PostgreSQL 19 on port `5433` (PostgreSQL 17 on `5432`) and pgAdmin 4 installed separately. Do not confuse those with the repository Docker DB on `55432`; pgAdmin connection instructions are in `README.md`.
- Workstation: Lenovo 12LN000BUS, Intel i5-13420H (8C/12T), 16 GB RAM, Samsung 512 GB SSD, Windows 11 Pro build 26300. Hyper-V/VBS active; WSL2 Ubuntu exposes VMX and `/dev/kvm` with nested KVM, `tyler` belongs to `kvm`, and read/write checks pass. Firecracker v1.19.0 is pinned and installed under `~/.local/bin`. WSL2 is validation-only; standalone Linux host path is undecided.
- Verification commands currently passing locally (2026-12-31): `npm run lint`, `npm run typecheck`, `npm test` (39 Node + 17 Vitest tests), `npm run test:integration` (36 DB tests), `npm run build`, `npm run db:migrate` (migrations 0001-0006 applied), `npm run db:ensure-runtime-role`, `npm run db:cleanup-auth`, and `docker compose ps`. CI workflow provisions PostgreSQL 17 and runs role setup, migrations plus integration tests; remote run `52898493211` passed on `7d59704` (and `52898154598` on `80eafa9`; baseline `52865885063` on `cf8f9d8`).
- Windows PowerShell note: if `npm.ps1` is blocked by execution policy, run via `npm.cmd` or `cmd /c "npm ..."`.

## Handoff constraints and cautions
- Keep tenant isolation server-side and deny by default; use `withTenantTransaction`/`forge_app` for tenant data, never migration credentials for runtime traffic.
- Do not commit `.env`, secrets, local build artifacts or `.next`.
- Update `README.md`, `docs/roadmap/TODO.md`, `CHANGELOG.md`, `CURRENT_STATE.md`, `NEXT_STEPS.md` and `KNOWN_ISSUES.md` with every meaningful change; mark DONE only with evidence.
- Run fresh typecheck/CI-safe checks (do not rely on generated `.next/types`; `layout.tsx` uses explicit `ReactNode`).

## Immediate next priorities
1. Verify register/login/logout end-to-end against the local Docker PostgreSQL instance and add automated coverage, plus live HTTP tests for the organization/project/file routes.
2. Add membership/ownership management UI and decide pending invitation tokens/expiry vs direct add; add a background orphan-blob reconciliation sweep and decide production storage/encryption/lifecycle; build the server-side tool execution loop, AI rate limits/token quotas, conversation persistence (if desired) and live provider smoke test on top of the completed Phase 3 AI core and Code Studio chat panel per `docs/roadmap/TODO.md`.
3. Terminal broker, preview proxy and Git integration (IDE-002/IDE-003) require sandbox prerequisites: in WSL2 Ubuntu add user `tyler` to the `kvm` group, restart WSL and verify `/dev/kvm` read/write; benchmark/free RAM, plan the standalone Linux/KVM host path, then validate a pinned Firecracker guest and implement S1–S3.

For each task define acceptance criteria, implement the smallest coherent change, test, document, update TODO/CHANGELOG/CURRENT_STATE/NEXT_STEPS. At session end list work, exact commands/tests and outcomes, failures, changed files, blockers and next three tasks. Never invent completion or claim an unrun check passed.
