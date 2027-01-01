# ADR-004: Possible Future Sandbox Host Topology

- Status: DEFERRED — depends on selecting a sandbox technology.
- Decision: No sandbox host topology is selected. If self-hosting is chosen later, evaluate a single host before introducing multi-host scheduling.
- Context: The current development workstation and Codespaces are for development, not tenant sandbox hosting.
- Consequences: Do not provision or design production host infrastructure from this proposal. Keep durable project source independent of any future disposable execution environment.
- Revisit when: Product requirements call for untrusted code execution and a sandbox approach is approved.
