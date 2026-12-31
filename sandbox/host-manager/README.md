# Firecracker Host Manager

Rust workspace for the privileged Firecracker host-control plane described in
`docs/sandbox/RUST_HOST_MANAGER.md`.

The current workspace contains a typed lifecycle state machine, a minimal
private Unix-socket Firecracker API client, a local storage-manager interface
for immutable base images and disposable per-VM overlays, a network-manager
interface for per-VM namespaces and TAP names, reconciliation decisions, and
typed internal provisioning/audit contracts. Privileged host operations remain
behind explicit interfaces and are not exposed to tenant processes. Storage,
network resources, and API contracts are not yet integrated with privileged
execution tests, quotas, signing/provenance checks, firewall policy, or host
reconciliation.
