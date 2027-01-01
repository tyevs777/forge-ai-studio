# Sandbox Security Model

Assume guest code, prompts, dependencies, repositories, build scripts and tool outputs are malicious. Threats include VM escape, host compromise, cross-tenant access, resource exhaustion, SSRF, credential theft, supply-chain compromise and data exfiltration.

Any future user-code execution design must define and validate an isolation boundary, least-privilege identities, unique resource ownership, patching, management/execution plane separation, default-deny ingress/egress, no platform secrets in guest environments, short-lived scoped task credentials, trusted images, CPU/RAM/disk/process/time limits, privileged-action audit, API rate limits and project backups independent of disposable execution storage. Firecracker with a jailer and seccomp is one possible future implementation, not a selected requirement.

Require approval for deployment, destructive operations, secret access, external publication, privilege escalation and network-policy changes. Do not expose to untrusted external users until isolation, tenant-boundary, network-policy, resource-exhaustion, image-integrity and recovery tests pass.
