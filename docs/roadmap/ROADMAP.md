# Master Roadmap

| Phase | Scope | Status | Exit criteria |
|---|---|---|---|
| 0 | Repository and docs | DONE | Docs committed; development environment reproducible |
| 1 | Platform foundation | IN PROGRESS | Auth, tenancy, project CRUD, CI and migrations verified |
| 2 | Sandbox execution approach | DEFERRED | Select and validate an isolated execution design only if product needs require one |
| 3 | AI core | DONE | Provider gateway, streaming, project context and metering |
| 4 | Code Studio | IN PROGRESS | Editor and project files; defer execution-linked terminal/preview features until a sandbox design is selected |
| 5 | Agents/workflows | IN PROGRESS | Scoped tools, durable runs, approvals and visual workflow |
| 6 | App builder/deploy | IN PROGRESS | Generated app, isolated build/test pipeline, approval-gated release and verified rollback |
| 7 | Commercial launch | BACKLOG | Billing, quotas, observability, security and recovery review |

Timelines are provisional until hardware, scope and capacity are measured. No phase is DONE based on code presence alone: require acceptance criteria, tests, docs, security checks and verification evidence.

The local E2B Embed stack on WSL2 has passed its startup smoke test and hosts Forge's development database. Its WSL2 idle-timeout issue remains open (DEV-002); a temporary detached client currently keeps it active until reboot or explicit shutdown. No product sandbox runtime or host has been selected. Generated-code execution/build and deployment remain deferred until an isolation design and deployment target are approved.

Development work may use GitHub Codespaces only within the account's included free allowance and with no billable usage. Codespaces are developer workspaces, not tenant sandboxes. Firecracker/KVM and a jailer remain possible future options, not committed work. AWS Free Tier is not approved as a sandbox host until zero-charge eligibility and compatibility are proven for a specific instance and a selected runtime.
