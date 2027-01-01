# Agent Template Troubleshooting

Updated: 2027-01-01.

- **400 invalid definition**: inspect returned `issues[].path` and message. Check strict key names, semantic version, repository without a tag, lowercase SHA-256 digest, allowed compatibility names, fixed `/workspace` and `forge` UID/GID, resource bounds, and the platform-owned initialization executable.
- **400 missing `Idempotency-Key`**: send a stable key for each create/version request. Replaying a key with a different body returns a conflict.
- **403 forbidden**: verify organization membership and `agent:manage` for writes or `agent:read` for reads/validation.
- **404 template/version not found**: IDs and versions are scoped to the requested organization; cross-tenant rows are intentionally hidden by authorization/RLS.
- **409 conflict**: template slug or version already exists, or an idempotency key was reused with a different request.
- **Draft cannot be provisioned**: expected. There is no trusted builder/publisher or template-to-sandbox binding yet. Do not directly update status or use an unverified image digest.
- **Kata/gVisor shown as compatible**: compatibility in the definition is declarative only. Only Docker currently exists; exact image/provider validation is pending.
- **Initialization or agent did not start**: the registry does not launch an agent process. `agent.enabled` is metadata; the runtime adapter and readiness protocol are future work.

The registry migration is `0010_agent_template_registry.sql`. Apply database migrations through the configured migration role using `npm run db:migrate`; do not edit an applied migration or run tests against the shared development database without an approved test database.
