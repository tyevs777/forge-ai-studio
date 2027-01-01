# Sandbox Execution — Future Options

No sandbox technology or hosting model is currently selected. Sandbox execution, terminal, preview and isolated builds are deferred. GitHub Codespaces is a developer workspace only and must not be used as a tenant sandbox.

Firecracker microVMs on Linux/KVM, with a jailer, are one possible future option—not a product requirement or active implementation plan. Existing host-manager code and WSL2 experiments are exploratory prototypes.

Any future execution design requires an explicit architecture decision, cost approval, threat model and validation plan. It must keep untrusted code out of the web/API process and demonstrate tenant isolation, network controls, resource limits, recovery and auditability before external use.

Do not provision a cloud host or install a production host OS for this work until an approach is selected and its spending constraints are confirmed.
