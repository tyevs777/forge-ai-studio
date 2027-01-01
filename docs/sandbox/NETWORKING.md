# Possible Future Sandbox Networking Design

This is a design reference only. No sandbox host or runtime has been selected.

## Zones
1. Management: workstation to host manager over private LAN/VPN and authenticated HTTPS/SSH.
2. Runtime control: manager to private runtime control interfaces only.
3. Guest: per-VM TAP interface and isolated network namespace.
4. Egress gateway: policy-controlled outbound access.
5. Preview ingress: authenticated reverse proxy to assigned VM/port.

## Rules
Never bind privileged runtime APIs publicly. A future isolation design must use default-deny networking, block execution environments from host management/private LAN/cloud metadata/other tenants, constrain egress through approved policy, enforce bandwidth/connection limits, use short-lived authenticated preview URLs, clean up resources on teardown and fail closed when gateways fail. Specific primitives depend on the future runtime choice.
