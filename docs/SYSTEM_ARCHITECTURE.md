# System Architecture

## Current and possible future topology
- Developer workspace: local Windows/WSL setup; GitHub Codespaces is allowed only within the included free allowance and for trusted development.
- Product control plane: Next.js/React/TypeScript modular monolith, PostgreSQL, optional Redis for cache/leases/rate limits, durable workflow engine, object storage.
- WF-001 queue foundation: PostgreSQL `workflow_jobs` table and typed queue operations support idempotent enqueue, atomic multi-worker claims (`FOR UPDATE SKIP LOCKED`), lease renewal, bounded retry/backoff and recovery of expired leases. The standalone `npm run worker:workflows` process polls registered job kinds, renews leases, recovers abandoned jobs and drains its current job on shutdown. Built-in handlers initially support repository health and fixed lint/typecheck/test/build checks; tenant-scoped agent, generic queue and research/improvement handlers must be registered only after their authorization and domain integrations are implemented.
- Possible future sandbox worker/host manager: no sandbox technology or host is selected. Firecracker/KVM with a jailer is one option for future evaluation, not an approved architecture.

## Domains
Identity/tenancy; organizations; workspaces/projects; source control; AI gateway; agents/tools; sandbox control; workflows; deployment; usage/billing/audit.

Identity and tenant authorization requirements are defined in [`IDENTITY_TENANCY_REQUIREMENTS.md`](IDENTITY_TENANCY_REQUIREMENTS.md). Organizations are the tenant boundary; authentication provider selection remains open.

## Possible future sandbox request path
If user-code execution is approved, the control plane must authenticate and authorize requests and route them to a separately isolated execution service. Its runtime, host topology, storage/network design and broker path must be selected and security-reviewed before implementation. Any privileged runtime API must remain private. Codespaces is a developer workspace, not this service.

## Failure handling
Use idempotency keys, explicit lifecycle state, health checks and reconciliation. Preserve artifacts on VM failure. Reject provisioning before disk or memory exhaustion. Egress gateway failure is fail-closed. Start modular; split services only for demonstrated scaling/security needs.
