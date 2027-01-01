# Sandbox Implementation Status

Updated: 2027-01-01

| Work item | Status | Evidence / remaining work |
|---|---|---|
| Repository audit | Implemented | Findings and Milestone 1 file-level plan recorded in `sandbox-infrastructure-audit.md`. |
| Milestone 1 — sandbox foundation | In progress | Tenant-RLS records, lifecycle/policy/provider contract, async project APIs, separate Docker worker, and unit tests are implemented. All nine migrations and the 42-test PostgreSQL 17 integration suite passed in a disposable database (41 passed, Docker test skipped there); the sandbox RLS/idempotency test also passed. The Docker provider integration passed against Debian 13 Slim `sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979`. The authenticated metrics API now reads live Docker metrics; preview remains unavailable. Workspace sync, quotas, expiry cleanup, and failure reconciliation remain open. |
| Milestone 2 — Linux worker infrastructure | Not started | Requires authenticated worker protocol, Debian 13 host configuration, registration/health/drain, and scheduling. |
| Milestone 3 — Kata integration | Not started | Requires a KVM-enabled Debian 13 worker and compatibility verification of Kata, containerd, guest kernel/image, and Cloud Hypervisor; test QEMU/KVM if Cloud Hypervisor is unsupported. |
| Milestone 4 — OCI image factory | Not started | Versioned Debian 13 images, provenance/SBOM/scanning, registry and Docker/Kata validation are not present. |
| Milestone 5 — workspace persistence | Not started | Sandbox workspace persistence and synchronization with project files are not implemented. |
| Milestone 6 — networking and preview gateway | Not started | Authenticated preview routing, default-deny policies, and egress/metadata enforcement are not implemented. |
| Milestone 7 — security/resource enforcement | Not started | Tenant boundary, exhaustion, resource, and adversarial tests remain required; no production isolation claim is made. |
| Milestone 8 — observability | Not started | Sandbox metrics, dashboards, and alerts are not implemented. |
| Milestone 9 — production orchestration | Not started | Multi-worker scheduling, draining, recovery, and autoscaling integration are not implemented. |

Status distinguishes code implementation from local test evidence and real infrastructure verification. No Debian 13/Kata/KVM production tests have been run as part of this status entry.

## Agent Template Add-on

| Add-on milestone | Status | Evidence / remaining work |
|---|---|---|
| A — Template registry foundation | In progress | Strict versioned JSON schema, lifecycle/runtime rules, organization-scoped RLS records, idempotent tenant-authorized services, audit events, list/create/get/version/validate routes, and unit/database tests exist. Migration `0010` and the PostgreSQL 17 integration suite passed in a disposable database. Cursor pagination, route-level HTTP tests, private/platform catalog visibility, and further compatibility validation remain open. |
| B — OCI image factory | Not started | No template Dockerfiles, reproducible build pipeline, registry publishing, scanning, SBOM, provenance, signing, or retention automation exists. |
| C — Standard agent templates | Not started | No published Base, Python, Node/TypeScript, Java, Go, Rust, .NET, or Full-Stack template image exists. |
| D — Sandbox provisioning integration | Not started | Sandbox creation still uses its existing server-selected profile/image. Registry versions cannot yet be selected or provisioned. No Kata provider or image compatibility attestation exists. |
| E — Agent runtime | Not started | `agent.enabled` is schema metadata only. There is no runtime adapter, tool execution loop, readiness protocol, artifact handling, or short-lived runtime credential injection. |
| F — Customer template management | Not started | Current definitions are organization-visible only; private sharing, controlled customization/builds, publishing, and project version pinning are not implemented. |

The template DB test applied `0010` only to a disposable PostgreSQL 17 instance; the user's configured database was not changed. Template runtime compatibility fields are declarations, not proof: only Docker is currently implemented, and no version can be provisioned until a trusted image pipeline publishes an immutable digest.
