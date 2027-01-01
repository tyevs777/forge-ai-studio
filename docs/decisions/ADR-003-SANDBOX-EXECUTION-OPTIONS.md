# ADR-003: Sandbox Execution Options

- Status: DEFERRED — NO SANDBOX TECHNOLOGY SELECTED (updated 2027-01-01)
- Decision: Do not commit to a product sandbox implementation or host topology yet. Firecracker microVMs on Linux/KVM, with a jailer, are possible future options for evaluation, not accepted requirements. Any future execution design needs a separate decision and security review.
- Current development: GitHub Codespaces is permitted only for trusted developer work within the account's included free compute/storage allowance and with no billing. It is not a tenant sandbox.
- Rationale: Defer infrastructure and operational commitments until sandbox product needs, threat model, budget and host feasibility are established.
- Trade-offs: User-code execution, terminal, preview and isolated builds remain deferred. Any future system will have real compute, storage, network, maintenance and security costs.
- Alternatives for future evaluation: self-operated microVMs, managed isolation services, or other appropriately isolated execution environments. Containers alone are not presumed sufficient for hostile tenant code.
- Consequences: Existing microVM/jailer and Rust host-manager artifacts are exploratory prototypes, not a production path. Do not expand or deploy them unless a future decision selects that approach. Never run untrusted code in the web/API process.

## Development cost constraint (updated 2027-01-01)

Development must incur **$0 in billing**. GitHub Codespaces is permitted for development only within the account's included free-tier allowance. Before use, confirm the account's remaining compute and storage allowance and billing controls; stop/delete Codespaces before included usage is exhausted. Do not enable paid overages, buy additional quota, or rely on trials/promotional credits. If the free allowance or a reliable $0 billing limit cannot be confirmed, use the local development setup instead.

AWS Free Tier is not approved for sandbox development. Free-tier eligibility alone does not establish that an instance can support a future execution design or that all associated usage is free. Do not launch an AWS instance until the exact account, offer, region and instance type are confirmed to incur no charges, and compatibility with a runtime selected in a future decision is demonstrated. Billing alarms alone are not a hard spending limit.

Firecracker/jailer work has no committed development or production phase or schedule. It may be reconsidered as one possible future option. Codespaces may be used as a developer workspace for trusted development and tests, but is not a substitute for a tenant sandbox and must not run arbitrary tenant or generated code as a service.

Historical exploratory research (2026-12-31; not a current recommendation): E2B Embed's Apache-2.0 Compose distribution bundles a control plane and Firecracker orchestrator for one Linux/KVM host, but requires Docker Engine 27+, `/dev/kvm`, `/dev/net/tun`, 12 GiB RAM recommended and 20 GiB free disk. Startup runs privileged host setup that changes modules, hugepages, sysctls, iptables and host directories; it is not safe to treat as an ordinary app container. The default hugepage pool reserves 4 GiB. Embed uses its own pinned runtime (then Firecracker `v1.17-0.5.0`, not this repository's `v1.19.0`), so it is a separate sandbox platform, not a drop-in for the Rust host-manager prototype. Its API is plain HTTP; the reference documents an unauthenticated orchestrator control port that must remain host-only. The development usage report is optional and can be disabled.

## Local WSL2 proof-of-concept (2026-12-31)

The official E2B runtime was pinned at commit `d0d46c7cffcc5013c89db5dbf5cb31385023891b` and started with Docker Engine inside Ubuntu WSL2. The preflight and official sandbox smoke test passed; the base template built and sandbox port 8080 was reachable through the loopback client proxy at `127.0.0.1:3002`. The workstation uses `HUGEPAGES=512` (1 GiB), `NBDS_MAX=8`, `NBD_POOL_SIZE=4`, `MAX_SANDBOXES_PER_NODE=1`, `MAX_STARTING_INSTANCES_PER_NODE=1`, and `E2B_USAGE_REPORT=off`. The installed stack currently uses API, migrator and orchestrator `v0.32.0`, Firecracker `v1.17-0.5.0`, PostgreSQL `18.7-alpine`, Redis `7.4.12`, and ClickHouse `25.8.30.16`.

Forge is restored into a separate `forge_ai_studio` database on that PostgreSQL service, with separate `forge_migrator` and least-privileged `forge_app` roles. The single database service is shared; there is no additional PostgreSQL container for Forge. Windows reaches it only through loopback port `55433`. The optional PostgreSQL 17 service in this repository is now gated by Compose profile `standalone-db` to avoid starting a duplicate database by default.

This historical test is evidence that E2B Embed started on this workstation; it does **not** validate this repository's Rust host-manager prototype, privileged policy, tenant isolation or recovery. WSL 3.0.5 also stopped the distro after about 75 seconds idle despite the configured 24-hour timeout (DEV-002). A separate experiment found that the jailer could not open `/dev/kvm` under WSL2. That result applies only if a Firecracker-based option is reconsidered; no standalone host is currently required or approved. Keep any E2B control interface host-only; paid E2B/Daytona services are not part of the development path.

E2B Embed is a local development PoC, not an approved product sandbox architecture or production dependency. Daytona BYOC and managed sandbox plans are excluded from the development path because they require paid Enterprise or usage-based services. Any paid production service is a separate future decision and must not become necessary for development or verification.
