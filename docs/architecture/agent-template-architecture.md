# Agent Template Architecture

Updated: 2027-01-01. This describes the implemented registry foundation and explicitly separates it from the not-yet-built image factory, sandbox binding, and agent runtime.

## Boundaries

- **Agent definitions** in `src/server/agents/` store organization-scoped prompts and tool allowlists. They do not execute code.
- **Agent templates** in `src/server/agent-templates/` describe a versioned OCI execution environment, declared runtimes, bounded resources, workspace conventions, and safe initialization metadata.
- **Sandbox provisioning** in `src/server/sandboxes/` currently resolves a server-owned profile and Docker image; it does not accept a template selection.
- **OCI image factory** and **agent runtime** do not exist yet. A template definition is not a built image or a running agent.

## Implemented registry

Migration `0010_agent_template_registry.sql` adds `agent_templates` and immutable `agent_template_versions`. Both tables use forced organization RLS. A version stores its strict `forge.ai/v1` JSON definition, OCI repository and SHA-256 digest, declared runtime compatibility, creator, status, and idempotency metadata. Database constraints and a trigger protect version identity/content and lifecycle transitions.

The schema currently supports organization-visible templates only. Private sharing and platform-global catalog entries are deferred. Versions are created as `draft`; the API does not expose build or publish transitions. The validation route revalidates the stored definition and does not attest that an image exists, is trusted, or works on a declared provider.

## API surface

- `GET/POST /api/organizations/{organizationId}/agent-templates`
- `GET /api/organizations/{organizationId}/agent-templates/{templateId}`
- `POST /api/organizations/{organizationId}/agent-templates/{templateId}/versions`
- `POST /api/organizations/{organizationId}/agent-templates/{templateId}/versions/{version}/validate`

Reads require `agent:read`; writes require `agent:manage`. Create/version requests require an `Idempotency-Key`. Mutations are audited. API versions remain immutable and draft-only. There is no separate public `/api/v1` surface; organization routes follow the existing application conventions.

## Runtime compatibility and provisioning plan

Definitions may declare `docker`, `kata`, or `gvisor` compatibility, but these values are claims from the definition, not validation results. Only Docker is implemented in the sandbox provider. Kata/gVisor are not accepted as active providers, and a template is not available for provisioning unless a trusted pipeline has built, verified, and published its immutable image digest.

Planned provisioning flow:

1. Authorize the project and resolve an organization-owned, published template version.
2. Verify registry provenance/digest and actual provider compatibility.
3. Apply server-owned isolation/resource/network policy; never treat template settings as policy overrides.
4. Attach the persistent project workspace, initialize inside the worker, and verify readiness.
5. Return scoped connection details only after the provider and agent runtime are ready.

The current sandbox create API remains unchanged. This flow must not be added until trusted image publishing, workspace persistence, provider enforcement, and failure cleanup are available.

## File-level implementation record and next plan

Implemented: `migrations/0010_agent_template_registry.sql`, `src/server/agent-templates/{template-schema,template-lifecycle,template-store,template-service}.ts`, organization routes under `src/app/api/organizations/[organizationId]/agent-templates/`, and unit/database integration tests under `tests/`. The list endpoint currently returns all organization templates; cursor pagination and direct HTTP route tests remain open.

Next: add API-level authorization/idempotency tests; build the Debian 13 base and Python image through a reproducible local image factory; verify digest/provenance; then integrate only published Docker-compatible templates with workspace persistence. Kata publication must remain blocked until the exact image/runtime combination has been tested on a real KVM worker.

## Current gaps

There are no template Dockerfiles or build/publish jobs, no image scanner/SBOM/provenance/signing pipeline, no project template pinning, no persistent project workspace mount, no customer init-script execution, and no agent runtime/readiness adapter. Disk quota enforcement and preview access are not implemented. Do not describe the registry as a usable production template marketplace.
