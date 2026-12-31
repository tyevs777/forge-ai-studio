# Forge AI Studio

An all-in-one AI development platform for professional developers and nontechnical creators.

## Current architecture
- Next.js, React and TypeScript modular monolith.
- Self-hosted PostgreSQL with versioned migrations and row-level security.
- Auth.js credentials authentication with bcrypt password hashing and revocable sessions.
- Internal user IDs remain canonical; organization membership and tenant authorization are enforced server-side.
- Code Studio at `/studio`: organization/project pickers, file explorer, text editor powered by server-backed project files, and an AI chat panel. File text content lives in a local object-storage adapter (`OBJECT_STORAGE_DIR`, default `.data/object-storage`) with metadata in PostgreSQL, optimistic-concurrency saves and audit events.
- Provider-neutral AI gateway (`POST /api/projects/[projectId]/ai/chat`): server-side OpenAI-compatible streaming adapter with bounded project context, tool-call events, usage metering in `ai_usage_events` and audit events; the Code Studio chat panel streams responses, attaches the open file and supports cancel. Configuration comes from `AI_PROVIDER`/`AI_BASE_URL`/`AI_API_KEY`/`AI_MODEL` (optional `AI_TIMEOUT_MS`); when unset the route fails closed with 503. No server-side tool execution loop yet.
- Agent definitions (Phase 5): `/api/organizations/[organizationId]/agents` and `/api/organizations/[organizationId]/agents/[agentId]` provide tenant-scoped CRUD over agent records (system prompt, status, scoped-tool allowlist from the server-owned catalog, optional model) with `agent:read`/`agent:manage` permissions and audit events; agent execution is not implemented yet.
- Rust host manager and Firecracker microVMs on Linux/KVM are planned; Windows remains the operator workstation. Hyper-V/VBS and WSL2 nested KVM are available for early validation, but a standalone Linux host path is still required for production-like work. Terminal, preview and Git integration in Code Studio are blocked on the sandbox track.

## Getting started
1. Install Node.js and Docker Desktop with Compose support.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and replace all placeholders with strong, distinct secrets.
4. Generate `AUTH_SECRET` using `npx auth secret`.
5. Start PostgreSQL with `docker compose up -d`.
6. Apply schema migrations with `npm run db:migrate`.
7. Start Forge with `npm run dev`.
8. Create an account at `/register`, then sign in at `/login`.
9. Open `/` for the workspace or `/studio` for Code Studio; project file bodies are stored under `.data/object-storage` unless `OBJECT_STORAGE_DIR` is set.

The compose configuration binds PostgreSQL to localhost on host port **55432** (container port 5432). The non-default host port avoids conflicts with the local Windows PostgreSQL services. It creates a dedicated non-superuser runtime role. Migrations use a separate owner connection. Never use the migration credentials for application traffic.

## Local database and pgAdmin 4
- Docker Compose starts `forge-ai-studio-postgres` (`postgres:17-alpine`) with a named volume and healthcheck. All migrations (`0001`–`0006`) are applied locally; `forge_app` is non-superuser without `BYPASSRLS`, and `forge_migrator` owns the schema.
- Local Windows PostgreSQL 19 is installed separately and listens on port **5433** (the older local PostgreSQL 17 service listens on **5432**). The repository uses the Docker instance on **55432** by default so the local services do not collide.
- To inspect the Docker database in pgAdmin 4, add a server with host `127.0.0.1`, port `55432`, maintenance database `forge_ai_studio`, and username `forge_app` for application-style access or `forge_migrator` for migrations. Use the matching password from `.env` (`FORGE_APP_PASSWORD` or `POSTGRES_PASSWORD`); loopback SSL is not required. Do not commit `.env`.
- Useful checks: `docker compose ps`, `docker compose logs postgres`, `npm run db:migrate`, `npm run db:ensure-runtime-role`, and `npm run db:cleanup-auth`.

## Validation
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:integration` (requires the Docker PostgreSQL database and `.env`; run `npm run db:ensure-runtime-role` first on existing volumes)
- `npm run build`

## Documentation
See `docs/PROJECT_OVERVIEW.md`, `docs/SYSTEM_ARCHITECTURE.md`, `docs/IDENTITY_TENANCY_REQUIREMENTS.md`, `docs/DATABASE_SCHEMA.md`, `docs/roadmap/`, `docs/handoff/` and `docs/sandbox/HOST_SETUP.md`.
