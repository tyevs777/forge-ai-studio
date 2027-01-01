# Agent Template Security

Updated: 2027-01-01.

## Current safeguards

- Definitions are validated with strict Zod objects and reject unknown fields, unsupported API versions, mutable image tags, invalid SHA-256 digests, unsupported runtime identifiers, out-of-range CPU/memory/time values, workspace traversal, policy weakening, and arbitrary initialization commands.
- Workspace and user metadata are fixed to `/workspace` and the non-root `forge` identity (UID/GID 1000). Initialization is limited to the platform-owned `forge-agent-init` executable.
- Only organization-visible definitions are accepted in this release. Tenant rows use forced RLS; service operations use `withAuthorizedTenantTransaction` and `agent:read`/`agent:manage`.
- Definition versions are immutable and digest-addressed. API-created versions remain drafts; no endpoint can build or publish a customer image.
- Sandbox provider selection remains server-owned. Templates cannot set privileged mode, a host path, a container socket, or provider choice in the sandbox API.

## Important limits

The registry does not verify that a repository/digest exists, that the image was built by Forge, or that its contents match the declared runtime. Runtime compatibility fields are untrusted declarations. The schema's `restricted` network value is metadata; it does not install an egress policy. Resource declarations do not enforce disk quota. Template records cannot yet be provisioned, and `agent.enabled` does not start an agent.

The Docker provider is for local development and is not a production boundary against hostile customer code. No Kata/KVM execution has been verified. Do not publish or execute customer-supplied images or scripts.

## Required gates before publishing or provisioning

1. Build only from approved pinned bases and dependencies in an isolated builder.
2. Scan dependencies and image layers, generate an SBOM, record build provenance, and sign/verify images where supported.
3. Resolve registry tags to immutable digests and store the verified digest/provenance.
4. Exercise each exact template on every runtime it declares; do not infer Kata compatibility from OCI format.
5. Enforce CPU, memory, process, disk, time, network, and tenant policy independently of template metadata.
6. Run adversarial tests for malicious startup behavior, resource exhaustion, metadata/private-network access, filesystem boundaries, credential leakage, and cross-tenant access.
7. Implement rollback, image revocation, retention, lifecycle cleanup, and audit trails.

## Deferred access controls

Private creator-only templates, global platform templates, team sharing, and customer-controlled builds are not implemented. Do not add a `private` visibility value until the API and store filter every list/get/version path by the intended access policy.
