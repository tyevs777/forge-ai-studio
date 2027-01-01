# Master Roadmap

[View the visual project roadmap flow](PROJECT_ROADMAP_FLOW.svg)

| Phase | Scope | Status | Exit criteria |
|---|---|---|---|
| 0 | Repository and docs | DONE | Docs committed; development environment reproducible |
| 1 | Platform foundation | IN PROGRESS | Auth, tenancy, project CRUD, CI and migrations verified |
| 2 | Single-host microVM | BLOCKED | KVM validated; create/start/stop/destroy; isolation tests |
| 3 | AI core | DONE | Provider gateway, streaming, project context and metering |
| 4 | Code Studio | IN PROGRESS | Editor, terminal broker, sandbox preview and Git |
| 5 | Agents/workflows | IN PROGRESS | Scoped tools, durable runs, approvals and visual workflow |
| 6 | App builder/deploy | IN PROGRESS | Generated app, isolated build/test pipeline, approval-gated release and verified rollback |
| 7 | Commercial launch | BACKLOG | Billing, quotas, observability, security and recovery review |

Timelines are provisional until hardware, scope and capacity are measured. No phase is DONE based on code presence alone: require acceptance criteria, tests, docs, security checks and verification evidence.

The local E2B Embed stack on WSL2 has passed its startup smoke test and hosts Forge's development database, but does not satisfy Phase 2's jailer, host-manager or isolation acceptance criteria. WSL2 still auto-stops after about 75 seconds idle despite its configured timeout (DEV-002); a temporary detached client currently keeps it active until reboot or explicit shutdown. WSL2 remains validation-only; Phase 6 generated-code execution/build and deployment remain gated on those controls and an approved deployment target.
