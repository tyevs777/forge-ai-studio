# Sandbox Troubleshooting (Milestone 1)

## Prerequisites

- Apply migrations using the configured migration connection: `npm run db:migrate`.
- Configure `SANDBOX_DOCKER_IMAGE` in the worker environment to an available, non-`latest` image containing UID 1000 and a writable `/workspace`.
- Ensure the local Docker Engine is running and accessible to the worker. Verify with `docker info`; do not change the existing PostgreSQL services or volumes.
- Run the web app and the dedicated sandbox worker as separate processes. Start the execution worker with `npm run worker:sandboxes`. It requires `DATABASE_URL` and access to Docker; the web/API process does not need Docker daemon access.

## Common failures

- `503` for `standard`: `SANDBOX_DOCKER_IMAGE` is missing, malformed, or uses `latest`. Configure a valid versioned image reference.
- `503` for `isolated`, `high-security`, or `wasm`: that provider is not implemented; these profiles fail closed rather than falling back to Docker.
- Sandbox operation remains `queued`: the sandbox worker is not running or cannot claim jobs. Check its process health, database configuration, and workflow lease logs.
- Operation is `failed`: the public operation response exposes only a safe error code. Inspect worker logs for provider availability without copying commands, source, credentials, or environment values into support artifacts.
- Docker reports a missing image: build/publish the configured image before starting a sandbox. The OCI image factory is not part of this milestone.
- Preview returns 501 until the authenticated preview gateway is implemented. The authenticated metrics API requires a running Docker sandbox; provider errors return 503.

## Current operational caveats

The Docker provider integration passed locally against Debian 13 Slim digest `sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979`; unit tests also exercise the provider with a fake command adapter. PostgreSQL 17 migrations and integration tests passed in a disposable database. No Kata/KVM worker is included in this milestone. Do not use this path for hostile external workloads or infer that a successful container start proves production isolation.
