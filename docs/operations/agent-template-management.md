# Agent Template Management

Updated: 2027-01-01. The current API supports organization-visible draft registry records only.

## Endpoints

- `GET /api/organizations/{organizationId}/agent-templates` lists templates visible to an authorized organization member.
- `POST /api/organizations/{organizationId}/agent-templates` creates a template with its first draft version.
- `GET /api/organizations/{organizationId}/agent-templates/{templateId}` retrieves a template and its versions.
- `POST /api/organizations/{organizationId}/agent-templates/{templateId}/versions` adds an immutable draft version.
- `POST /api/organizations/{organizationId}/agent-templates/{templateId}/versions/{version}/validate` revalidates a saved version.

Creation/version requests use a JSON body shaped as `{ "definition": { ... } }` and require `Idempotency-Key`. Read access uses `agent:read`; mutations use `agent:manage`. Mutations are tenant-scoped and audited. Validation errors include field paths; other errors use the normal Forge JSON envelope.

## Operational limits

API-created records stay in `draft`. There is no build, publish, deprecate, disable, or delete API; no customer image is executed. Validation is schema validation only, not a registry lookup or compatibility/security attestation. `provisioningAvailable` remains false for drafts.

The list endpoint currently has no cursor pagination and is intended only for the initial registry slice. Private creator-only visibility is not supported; definitions must use organization visibility. Do not edit registry rows directly to force a lifecycle transition or publish status. A trusted image builder and release process must own those transitions when implemented.
