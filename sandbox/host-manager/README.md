# Exploratory Sandbox Host Manager

This Rust workspace is an exploratory prototype, not an approved product architecture. No sandbox runtime or host has been selected. Its current microVM-specific implementation is a possible future option only; do not deploy or extend this workspace for tenant workloads without a separate architecture and security decision.

The current workspace contains a typed lifecycle state machine, a minimal
private Unix-socket runtime client prototype, a local storage-manager interface
for immutable base images and disposable per-VM overlays, a network-manager
interface for per-VM namespaces and TAP names, reconciliation decisions, and
typed internal provisioning/audit contracts. Privileged host operations remain
behind explicit interfaces and are not exposed to tenant processes. Storage, network resources, reconciliation, API contracts, and S3 policy
foundations are tested locally, but they are not yet integrated with
privileged execution tests, durable orchestration, signing/provenance checks,
or a production-like host.
