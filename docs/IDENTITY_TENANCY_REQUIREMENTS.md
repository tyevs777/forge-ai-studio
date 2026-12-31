# Self-hosted PostgreSQL and Authentication

## Architecture
- PostgreSQL is self-hosted with Docker Compose for development and may be deployed on a private server.
- Auth.js manages encrypted JWT sessions. Password hashes are stored in the internal users table using bcrypt.
- Auth.js session IDs are stored in PostgreSQL and checked on each authenticated request, allowing server-side revocation on the next request.
- Internal users.id remains the canonical identity for memberships and tenant RLS.

## Local setup
1. Use Ubuntu WSL2 Docker Engine and the pinned local E2B Embed stack (see `docs/sandbox/HOST_SETUP.md`); Docker Desktop is stopped on the current workstation.
2. Copy .env.example to .env.
3. Set distinct strong `POSTGRES_PASSWORD` and `FORGE_APP_PASSWORD` values for the Forge migration and runtime roles; mirror them in the connection strings.
4. Generate AUTH_SECRET with npx auth secret.
5. Start E2B Compose and connect Forge to its PostgreSQL on 127.0.0.1:55433. The repository's PostgreSQL 17 container is optional under the `standalone-db` profile on port 55432.
6. Apply migrations: npm run db:migrate.
7. Start Forge: npm run dev.

E2B PostgreSQL is loopback-published and persists in its Docker volume. Forge has its own database and roles: `forge_app` has no superuser, table-owner or `BYPASSRLS` privileges, and `forge_migrator` is migration-only. Integration fixtures that seed/clean across forced RLS may use the optional private `TEST_ADMIN_DATABASE_URL`; never use that connection for application traffic.

## Authentication
- Registration: /register. Sign-in: /login.
- Passwords require at least 12 characters and are bcrypt-hashed.
- Password input is limited to 72 UTF-8 bytes due to bcrypt limits.
- Sessions use Auth.js encrypted JWT cookies plus a server-side auth_sessions record.
- Disabled users, expired sessions and revoked sessions fail closed.
- Auth.js Credentials requires JWT sessions; auth_sessions provides database-backed revocation.

## Operational security
- Never expose PostgreSQL publicly; use private networking/VPN and TLS for remote access.
- Back up the database volume and test restores.
- Keep secrets out of source control and use a deployment secret manager in production.
- Set DATABASE_SSL=true for remote TLS with a trusted certificate.
- Add rate limiting, email verification, password reset, MFA/passkeys, suspicious-login detection and audit events before public launch.
- Review grants if the migration owner changes.

## Tenant controls
Existing organization membership, owner/admin/member permissions, transaction-local tenant context, project repository and RLS remain. Private APIs must authenticate, resolve active organization membership and authorize each action before accessing tenant data.
