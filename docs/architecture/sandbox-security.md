# Sandbox Security

Updated: 2027-01-01. This is the current Milestone 1 security boundary and its known limitations.

## Implemented controls

- Every public sandbox API route requires an authenticated principal. Tenant operations use the existing membership/role check and RLS context in one transaction; sandbox rows are forced-RLS tenant data and each sandbox references a project in the same organization.
- Runtime/provider selection and resource limits are server-owned. Only the `standard` profile currently maps to Docker; unsupported isolation profiles fail closed.
- The control plane enqueues typed operations and does not execute customer commands. The separate `worker:sandboxes` process handles only sandbox jobs; command text is stored in the tenant-RLS operation row rather than in workflow payloads or logs.
- Docker containers use `--network=none`, bounded CPU/memory/process count, read-only root, a small `noexec` temporary filesystem, dropped capabilities, `no-new-privileges`, a non-root UID, and no host socket or host filesystem mount. Commands have a configured timeout and bounded output.
- Audit events record requested lifecycle actions without command content. API errors do not expose provider diagnostics.

## Current limitations and safe-use boundary

Docker daemon access is highly privileged. The local Docker worker is a development execution path only and must not be described as production-grade isolation for hostile multi-tenant code. Keep the daemon socket outside customer containers and restrict access to a dedicated worker identity. A worker compromise can affect its Docker host.

Storage quotas are not enforced; the named workspace volume is isolated per sandbox but is not synchronized to the Forge project file/object store and is retained after container destruction. Output is bounded and tenant-RLS-protected but no configurable secret-redaction pipeline exists. No tenant secret injection is implemented.

No live metrics collector, preview gateway, inbound publishing, network egress filter, metadata protection test, fork/memory/disk/process exhaustion test, expiration cleanup, or crash-reconciliation test is implemented. No actual Docker daemon integration or KVM/Kata test ran in this environment. Therefore do not expose this path to untrusted external customers, and do not claim that tenant isolation, container escape resistance, or production safety has been verified.

## Production target

The active target is Debian 13 workers with containerd and Kata Containers, one guest VM per independently isolated customer workload. Cloud Hypervisor is the initial candidate with QEMU/KVM as fallback after compatibility testing. The repository's earlier Firecracker ADR and operations documents must be reconciled before the Linux worker/Kata milestone. Actual guest, kernel, hypervisor, network, resource, and adversarial tests are mandatory before any production isolation claim.
