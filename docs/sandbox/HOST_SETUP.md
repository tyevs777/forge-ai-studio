# Linux Host Setup

## Known Windows workstation
Measured 2026-12-30: Lenovo 12LN000BUS; Intel 13th Gen Core i5-13420H (8 cores/12 threads); 16,805,761,024 bytes RAM (~16 GB); Samsung MZALQ512HBLU-00BL2 512 GB SSD; C: ~476 GiB total with ~200 GiB free; Windows 11 Pro build 26300; UEFI BIOS M4YKT1FA.

Hyper-V, HypervisorPlatform, VirtualMachinePlatform and WSL features are enabled; HypervisorPresent=True and VBS is running. `Win32_Processor` reports virtualization fields False because the active hypervisor masks them. WSL2 (WSL 3.0.5, kernel 6.18.58.1-microsoft-standard-WSL2) Ubuntu has VMX exposed, `kvm`/`kvm_intel` loaded with `nested=Y`, and `/dev/kvm` present as `root:kvm` with mode `crw-rw----`. The default WSL user `tyler` belongs to `kvm` and `docker`, and `/dev/kvm` read/write checks pass. Docker Engine 29.1.3 and Compose 2.40.3 run inside Ubuntu; Windows Docker Desktop is stopped. `%UserProfile%\\.wslconfig` sets a 12 GB WSL memory cap (verified effective) and `vmIdleTimeout=86400000`; however, this WSL 3.0.5 instance still stopped Ubuntu and closed port `55433` after about 75 seconds idle. Follow-up is tracked as DEV-002. The earlier ~2.1 GiB free-RAM observation was taken while Docker Desktop was running.

This workstation is suitable for development and cautious single-VM experiments, not assumed concurrent workloads. WSL2 nested KVM is a validation path only. An Amazon Linux 2023 EC2 host now passes a jailed single-VM smoke test, but is not approved for production-like or public multi-tenant execution. Do not repartition or install Linux before completing backup/recovery planning.

## Preflight
1. Back up Windows data and verify recovery media.
2. In WSL2 Ubuntu, confirm the user belongs to `kvm` and `/dev/kvm` read/write access passes.
3. Docker Desktop is stopped; keep the 12 GB `.wslconfig` cap and review current host memory before VM experiments. Note that the configured WSL idle timeout did not prevent shutdown in the observed test.
4. Review storage layout and choose a separate disk/dedicated Linux host where possible.
5. Install supported Ubuntu Server LTS only after the above.

## WSL2 nested validation (optional, not production-like)
```bash
uname -r
nproc
free -m
grep -m1 -o -E 'vmx|svm' /proc/cpuinfo
ls -l /dev/kvm
getent group kvm
test -r /dev/kvm && test -w /dev/kvm && echo kvm-rw
```
Current result: `/dev/kvm` exists, VMX/KVM modules are loaded, `tyler` belongs to `kvm`, and `kvm-rw` passes. Firecracker v1.19.0 is pinned and installed under `~/.local/bin`; the official x86_64 release tarball passed SHA-256 verification, and both binary `--version` checks pass. Guest artifacts are staged under `~/.local/share/firecracker/s1-004`: official CI x86_64 `vmlinux-6.1.188`, Ubuntu 24.04 squashfs, recorded SHA-256 hashes and a validated 1 GiB ext4 rootfs. A minimal 1-vCPU/256-MiB guest booted successfully and reached Ubuntu 24.04 automatic root login; at 10 seconds Firecracker showed RSS 95,260 KiB, VSZ 270,496 KiB and 20.6% CPU.

Jailer validation remains blocked in WSL2: the jailed Firecracker process runs as uid/gid 1000/991 and the jail contains a `kvm`-owned `/dev/kvm`, but KVM creation fails with Permission denied. Direct host launch succeeds. The separate EC2 validation host now passes a jailed smoke boot; this does not complete production-like network, storage, recovery or adversarial isolation gates.

Host-path decision: use WSL2 nested KVM and the EC2 instance only for validation. The EC2 instance currently consumes AWS credits, which do not satisfy the repository's $0 incremental external-spend requirement. No production host or production cost model is approved.

## EC2 Firecracker validation host (2027-01-01)

The user-provided host is an EC2 `m7i-flex.large` in `us-east-2`, running Amazon Linux 2023.12.20261219 x86_64 with host kernel `6.18.65-135.196.amzn2023.x86_64`. The user confirmed AWS credits cover current usage; this is not evidence of Free Tier eligibility or compliance with the $0 incremental external-spend requirement. Recheck billing coverage before continued use.

`/dev/kvm` is `root:kvm`, mode `0660`; `ec2-user` is in the `kvm` group and read/write access passed. Firecracker and jailer v1.19.0 are installed in `/usr/local/bin` from the official x86_64 release archive after SHA-256 verification (`400ed33374acad0ab938d0462bfcc4b86a972ea0ae36c8caaab2cf9dc9df5d4a`). The `fc-vm-001` non-login account (uid/gid 993) and root-owned `/srv/jailer` mode `0750` were created. cgroup v2 has `cpu`, `io`, `memory` and `pids` enabled for child cgroups; `cpuset` is available but not enabled.

On 2027-01-01, a jailed Firecracker v1.19.0 smoke VM booted the official Firecracker CI kernel `vmlinux-6.18.69` and Ubuntu 24.04.5 rootfs. It used one vCPU, 512 MiB guest RAM, cgroup limits `cpu.max=100000 100000`, `memory.max=1073741824`, `pids.max=64`, `no-file=1024`, and `fsize=1073741824`. The jailer used uid/gid 993 and a per-VM network namespace with only loopback (down); no guest NIC was configured. The API accepted machine, boot-source, drive and start requests, and Ubuntu reached multi-user target and automatic root console. The guest halted; the exact Firecracker PID was terminated and the user confirmed smoke-test jail, namespace, cgroup and staged artifact cleanup.

This is a single-VM validation result only. It does not verify the repository's host-manager integration, nftables policy, guest-to-host/private-network denial, durable storage, image provenance, audit, crash recovery or adversarial isolation. Do not run untrusted project/customer code or expose this host to tenants.

## Local E2B Embed development stack

The official E2B runtime (`https://github.com/e2b-dev/runtime.git`) is pinned at `d0d46c7cffcc5013c89db5dbf5cb31385023891b` under `/opt/e2b-runtime`; private configuration and secrets are under `/opt/e2b-embed` and must not be copied into Git. E2B's preflight and official smoke test passed, including the base template build and a sandbox HTTP request to port 8080 through the loopback proxy at `http://127.0.0.1:3002`.

Local limits are `HUGEPAGES=512` (1 GiB), `NBDS_MAX=8`, `NBD_POOL_SIZE=4`, one sandbox and one starting instance per node, and usage reporting disabled. E2B and Forge share one PostgreSQL 18.7 service but use separate databases and roles; Windows reaches Forge's `forge_ai_studio` database through `127.0.0.1:55433`. The normal-user startup command is:

```powershell
wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait
```

WSL 3.0.5 has stopped Ubuntu after about 75 seconds idle despite the configured timeout. A detached `wsl.exe -d Ubuntu -- sleep infinity` client is active as a temporary keepalive for this handoff; a 240-second WSL client test and the current healthy Compose state confirmed the workaround. It is not persistent across Windows restart or `wsl.exe --shutdown`; DEV-002 tracks a durable fix. Use the same Compose arguments with `down` to stop E2B; do not add `-v`. A WSL shutdown stops containers, but Docker volumes persist. The old Docker Desktop Forge container and volume remain preserved.

The E2B smoke test is not evidence for this repository's own Firecracker jailer, Rust host manager or privileged isolation controls. Direct jailer access to `/dev/kvm` remains blocked in WSL2, so use this stack for development only and keep generated-code execution gated on a supported standalone host.

## Linux validation
Run `uname -a`, `lscpu`, `egrep -c '(vmx|svm)' /proc/cpuinfo`, `ls -l /dev/kvm`, and `test -r /dev/kvm && test -w /dev/kvm`. The EC2 validation host passed these checks and a jailed smoke boot; privileged S3 policy, host-manager integration and recovery tests are still required before production-like or tenant use.
