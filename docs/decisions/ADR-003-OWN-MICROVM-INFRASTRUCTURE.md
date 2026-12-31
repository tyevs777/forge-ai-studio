# ADR-003: Operate Our Own Firecracker Sandbox Infrastructure

- Status: ACCEPTED AS PRODUCT REQUIREMENT; IMPLEMENTATION IN PROGRESS
- Decision: Build and operate a self-owned Firecracker microVM execution platform on Linux/KVM; Windows remains the primary workstation.
- Initial scale: One host, with host registry/scheduler abstraction for future multi-host growth.
- Rationale: Control over execution, portability, isolation model and long-term unit economics.
- Trade-offs: Hardware, electricity/hosting, storage, networking, maintenance and security operations remain real costs; operator owns patching and hardening.
- Alternatives: Metered managed sandboxes, containers alone, general-purpose hypervisor VMs.
- Consequences: Rust host manager, jailer, KVM validation, guest image pipeline, network policy, quotas, observability and recovery must exist before external untrusted use. Docker Compose is for development, CI dependencies and trusted control-plane services; Docker containers alone are not the isolation boundary for untrusted tenant code.

## Development cost constraint (2026-12-31)

The development cycle must require **$0 in incremental external charges** for tools, hosted compute, sandbox execution, AI APIs and CI. Local builds, tests and sandbox iteration must use open-source software and services on already available hardware. Free trials and promotional credits do not satisfy this requirement. This treats existing hardware, electricity and Internet access as already available; their real operating costs are not zero.

Read-only E2B Embed review (2026-12-31): its Apache-2.0 Compose distribution bundles a control plane and Firecracker orchestrator for one Linux/KVM host, but requires Docker Engine 27+, `/dev/kvm`, `/dev/net/tun`, 12 GiB RAM recommended and 20 GiB free disk. Startup runs privileged host setup that changes modules, hugepages, sysctls, iptables and host directories; it is not safe to treat as an ordinary app container. The default hugepage pool reserves 4 GiB. Embed uses its own pinned runtime (currently Firecracker `v1.17-0.5.0`, not this repository's `v1.19.0`), so it is a separate sandbox platform, not a drop-in for the Rust host manager. Its API is plain HTTP; the reference documents an unauthenticated orchestrator control port that must remain host-only. The development usage report is optional and can be disabled. The initial recommendation to defer installation was superseded by the local WSL2 proof-of-concept below.

## Local WSL2 proof-of-concept (2026-12-31)

The official E2B runtime was pinned at commit `d0d46c7cffcc5013c89db5dbf5cb31385023891b` and started with Docker Engine inside Ubuntu WSL2. The preflight and official sandbox smoke test passed; the base template built and sandbox port 8080 was reachable through the loopback client proxy at `127.0.0.1:3002`. The workstation uses `HUGEPAGES=512` (1 GiB), `NBDS_MAX=8`, `NBD_POOL_SIZE=4`, `MAX_SANDBOXES_PER_NODE=1`, `MAX_STARTING_INSTANCES_PER_NODE=1`, and `E2B_USAGE_REPORT=off`. The installed stack currently uses API, migrator and orchestrator `v0.32.0`, Firecracker `v1.17-0.5.0`, PostgreSQL `18.7-alpine`, Redis `7.4.12`, and ClickHouse `25.8.30.16`.

Forge is restored into a separate `forge_ai_studio` database on that PostgreSQL service, with separate `forge_migrator` and least-privileged `forge_app` roles. The single database service is shared; there is no additional PostgreSQL container for Forge. Windows reaches it only through loopback port `55433`. The optional PostgreSQL 17 service in this repository is now gated by Compose profile `standalone-db` to avoid starting a duplicate database by default.

This is evidence that the E2B development stack can start on this workstation; it does **not** validate this repository's Rust host manager, jailer execution, privileged S3 policy, tenant isolation between Firecracker guests, or production-like recovery. WSL 3.0.5 also stopped the distro after about 75 seconds idle despite the configured 24-hour timeout, so continuous local service availability remains open (DEV-002). The direct Firecracker jailer remains blocked under WSL2, so a supported standalone Linux/KVM host is still required before claiming those gates or running untrusted generated code. Keep the E2B orchestrator control interface host-only and do not enable paid E2B/Daytona services for the $0 development cycle.

E2B Embed is an accepted local development PoC, not an approved replacement for the product's own host-manager architecture or a production dependency. Daytona BYOC and managed sandbox plans are excluded from the development path because they require paid Enterprise or usage-based services. Any paid production service is a separate decision and must not become necessary for development or verification.
