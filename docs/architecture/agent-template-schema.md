# Agent Template Schema

Updated: 2027-01-01.

The implementation accepts JSON over the organization API and validates it with `agentTemplateDefinitionSchema` in `src/server/agent-templates/template-schema.ts`. No YAML parser is installed. The API version is `forge.ai/v1`; unknown properties are rejected.

## Current fields and constraints

| Field | Validation |
|---|---|
| `metadata.slug` | Lowercase hyphen-separated slug, at most 64 characters. |
| `metadata.name` / `description` | Name 1-120 characters; description at most 2,000. |
| `metadata.version` | Semantic version. Versions are immutable within a template. |
| `metadata.category` | Lowercase slug, at most 64 characters, allowing future language/framework/specialized categories without schema churn. |
| `metadata.visibility` | `organization` only; private/platform visibility is deferred. |
| `image.repository` | Lowercase OCI repository without a tag. |
| `image.digest` | Immutable `sha256:` plus 64 lowercase hex characters. Image existence/provenance is not verified yet. |
| `runtime.preferred` / `compatibleWith` | `docker`, `kata`, or `gvisor`; preferred must be listed and entries must be unique. Declarations are not compatibility attestations. |
| `agent.enabled` | Boolean metadata only; no runtime is started. |
| `agent.workspace` | Exactly `/workspace`, persistent. |
| `agent.user` | `forge`, UID 1000, GID 1000. |
| `resources` | CPU 1-8 cores, memory 128-8192 MiB, execution timeout 1-3600 seconds. Disk quota is not part of this schema yet. |
| `security` | `privileged: false`, read-only root filesystem required, network is `none` or `restricted`. These are declarations, not all enforced template controls. |
| `initialization.executable` | Exactly `forge-agent-init`; arbitrary commands and scripts are rejected. |

Example (digest placeholder is explanatory and must be replaced with a valid digest):

```json
{
  "apiVersion": "forge.ai/v1",
  "kind": "AgentTemplate",
  "metadata": {
    "slug": "python-agent",
    "name": "Python Agent",
    "version": "1.0.0",
    "description": "Python development environment",
    "category": "language",
    "visibility": "organization"
  },
  "image": {
    "repository": "registry.example.com/forge/python-agent",
    "digest": "sha256:<64 lowercase hex characters>"
  },
  "runtime": {
    "preferred": "docker",
    "compatibleWith": ["docker"]
  },
  "agent": {
    "enabled": true,
    "workspace": { "path": "/workspace", "persistent": true },
    "user": { "name": "forge", "uid": 1000, "gid": 1000 }
  },
  "resources": {
    "cpuCores": 2,
    "memoryMiB": 4096,
    "executionTimeoutSeconds": 3600
  },
  "security": {
    "privileged": false,
    "rootFilesystemReadOnly": true,
    "network": "restricted"
  },
  "initialization": { "executable": "forge-agent-init" }
}
```

Validation confirms definition structure and bounds only. It does not build, scan, sign, publish, or provision the image.
