# Sandbox Provider Interface

Updated: 2027-01-01.

The provider contract is in `src/server/sandboxes/sandbox-provider.ts`. It accepts a server-assigned sandbox ID, image reference, and trusted resource limits; it exposes create/start/stop/restart/destroy, command execution, status, metrics, and preview URL operations. The application stores the provider name and selects it from server policy, never from a client-supplied provider field.

`DockerSandboxProvider` is the only implemented provider. It uses Docker CLI argument arrays, deterministic container/volume names, network isolation, CPU/memory/process ceilings, and bounded command execution. Its preview method fails closed because a gateway is not yet configured. Its Docker metrics are exposed through the authenticated project metrics API.

Only the `standard` profile is currently supported and maps to Docker. `isolated` and `high-security` are reserved for Kata; `wasm` is reserved for Wasmtime. Do not silently map these profiles to Docker. Kata, gVisor, Wasmtime, and Firecracker providers remain unimplemented.

The interface intentionally does not expose a host shell, runtime socket, arbitrary provider selection, or host path mounts to tenant code. Provider calls are made only from the separate execution worker. Docker named workspace volumes survive container stop/start, but Forge project-file sync, workspace snapshots, retention policy, and volume cleanup remain future capabilities.
