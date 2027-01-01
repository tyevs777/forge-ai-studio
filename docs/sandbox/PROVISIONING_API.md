# Sandbox Provisioning API — Draft v0

Future design sketch only; no sandbox runtime or host is selected.

All endpoints are internal control-plane APIs authenticated with workload identity or mTLS. Tenants call the control plane, never host managers directly.

- POST /internal/v1/sandboxes: create using Idempotency-Key; request includes project_id, image_id, profile, ttl_seconds and network_policy_id; returns 202, sandbox_id, REQUESTED and status_url.
- GET /internal/v1/sandboxes/{id}: status, host, resource profile, readiness, timestamps and failure reason; never secrets or privileged runtime socket paths.
- POST /internal/v1/sandboxes/{id}/actions: stop, restart, snapshot or destroy; destructive actions require authorization/audit and destroy is idempotent.
- POST /internal/v1/sandboxes/{id}/exec: trusted internal workers only; allowlisted task contract, scoped identity, timeout, output cap and audit. Never arbitrary host shell.

Validate inputs, enforce tenant quotas/authorization, use correlation IDs and explicit state/conflict responses, never log credentials. Publish lifecycle events for requested, ready, failed, stopped, snapshot_created and destroyed. Version API compatibility.
