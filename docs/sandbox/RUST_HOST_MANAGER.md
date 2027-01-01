# Possible Future Rust Host Manager Design

This is an exploratory design, not an approved product architecture. No sandbox runtime has been selected. Firecracker/KVM and a jailer are possible future options only.

## Responsibilities
If a self-operated runtime is selected, a host manager could register host capabilities/heartbeats; validate requests; reserve CPU/RAM/disk; provision least-privilege identities, isolated networking and storage; launch/configure the chosen runtime through private interfaces; wait for readiness; emit lifecycle events/metrics; stop/snapshot/destroy; garbage-collect; and reconcile actual host state after restart.

## Crate boundaries
Possible modules, subject to a future architecture decision: host-manager-api, host-manager-core, a runtime client, network/storage managers, scheduler, guest protocol and telemetry.

## Lifecycle
REQUESTED -> VALIDATING -> RESERVED -> PREPARING -> STARTING -> READY -> STOPPING -> STOPPED -> DESTROYED. Any state may enter FAILED with structured reason and cleanup/reconciliation.

No tenant arbitrary shell, provider calls, unvalidated runtime configuration or platform-wide secrets. If this design is selected, test privileged OS operations behind narrow interfaces and fakes before host integration. Quarantine unknown processes/resources during reconciliation; never silently adopt them.
