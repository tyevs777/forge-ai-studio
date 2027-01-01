# OCI Agent Image Builds

Updated: 2027-01-01.

## Current state

There is no agent-template image factory, template Dockerfile, image-publishing command, registry credential configuration, scanning job, SBOM/provenance/signing integration, or retention policy in this checkout. The Debian 13 Slim image used by the sandbox provider integration test is only test input; it is not a Forge agent image.

Template API records require an OCI repository plus immutable SHA-256 digest, but creation does not contact a registry or establish image provenance. Versions remain drafts, so they cannot be provisioned.

## Required build design

When implemented, use Debian 13 Slim as the pinned base and shared, versioned layers:

1. Debian base and minimal OS utilities.
2. Common development tools and the non-root `forge` user.
3. Language runtime layers.
4. Framework dependencies.
5. Platform-owned runtime/init utilities.
6. Thin template-specific configuration.

Builds must be reproducible, use pinned base/dependencies, run in a separate trusted build plane, and never execute customer build commands in the control plane. Publish versioned images to a private registry; resolve tags to immutable digests. Scan vulnerabilities, emit an SBOM and provenance, sign/verify where supported, and define revocation/retention/cleanup.

No image can be called production-ready until both its image supply chain and exact runtime compatibility have been verified. Docker validation does not substitute for Kata/KVM validation.
