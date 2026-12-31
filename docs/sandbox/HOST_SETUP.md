# Linux Host Setup

## Known Windows workstation
Measured 2026-12-30: Lenovo 12LN000BUS; Intel 13th Gen Core i5-13420H (8 cores/12 threads); 16,805,761,024 bytes RAM (~16 GB); Samsung MZALQ512HBLU-00BL2 512 GB SSD; C: ~476 GiB total with ~200 GiB free; Windows 11 Pro build 26300; UEFI BIOS M4YKT1FA.

Hyper-V, HypervisorPlatform, VirtualMachinePlatform and WSL features are enabled; HypervisorPresent=True and VBS is running. `Win32_Processor` reports virtualization fields False because the active hypervisor masks them. WSL2 (WSL 3.0.5, kernel 6.18.58.1-microsoft-standard-WSL2) Ubuntu has VMX exposed, `kvm`/`kvm_intel` loaded with `nested=Y`, and `/dev/kvm` present as `root:kvm` with mode `crw-rw----`. The default WSL user `tyler` belongs to `kvm` and `docker`, and `/dev/kvm` read/write checks pass. Docker Engine 29.1.3 and Compose 2.40.3 run inside Ubuntu; Windows Docker Desktop is stopped. `%UserProfile%\\.wslconfig` sets a 12 GB WSL memory cap (verified effective) and `vmIdleTimeout=86400000`; however, this WSL 3.0.5 instance still stopped Ubuntu and closed port `55433` after about 75 seconds idle. Follow-up is tracked as DEV-002. The earlier ~2.1 GiB free-RAM observation was taken while Docker Desktop was running.

This is suitable for development and cautious single-VM experiments, not assumed concurrent workloads. WSL2 nested KVM is a validation path only; choose a standalone Linux host path before production-like Firecracker work. Do not repartition or install Linux before completing backup/recovery planning.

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

Jailer validation remains blocked in WSL2: the jailed Firecracker process runs as uid/gid 1000/991 and the jail contains a `kvm`-owned `/dev/kvm`, but KVM creation fails with Permission denied. Direct host launch succeeds, so production-like jailer isolation requires a supported standalone Linux/KVM host.

Host-path decision: WSL2 nested KVM only for validation, using snapshots for recovery. No production-like Linux host is selected.

## Local E2B Embed development stack

The official E2B runtime (`https://github.com/e2b-dev/runtime.git`) is pinned at `d0d46c7cffcc5013c89db5dbf5cb31385023891b` under `/opt/e2b-runtime`; private configuration and secrets are under `/opt/e2b-embed` and must not be copied into Git. E2B's preflight and official smoke test passed, including the base template build and a sandbox HTTP request to port 8080 through the loopback proxy at `http://127.0.0.1:3002`.

Local limits are `HUGEPAGES=512` (1 GiB), `NBDS_MAX=8`, `NBD_POOL_SIZE=4`, one sandbox and one starting instance per node, and usage reporting disabled. E2B and Forge share one PostgreSQL 18.7 service but use separate databases and roles; Windows reaches Forge's `forge_ai_studio` database through `127.0.0.1:55433`. The normal-user startup command is:

```powershell
wsl.exe -d Ubuntu -- docker compose --env-file /opt/e2b-embed/.env -f /opt/e2b-runtime/embed/compose/compose.yaml -f /opt/e2b-embed/compose.override.yaml up -d --wait
```

WSL 3.0.5 has stopped Ubuntu after about 75 seconds idle despite the configured timeout. A detached `wsl.exe -d Ubuntu -- sleep infinity` client is active as a temporary keepalive for this handoff; a 240-second WSL client test and the current healthy Compose state confirmed the workaround. It is not persistent across Windows restart or `wsl.exe --shutdown`; DEV-002 tracks a durable fix. Use the same Compose arguments with `down` to stop E2B; do not add `-v`. A WSL shutdown stops containers, but Docker volumes persist. The old Docker Desktop Forge container and volume remain preserved.

The E2B smoke test is not evidence for this repository's own Firecracker jailer, Rust host manager or privileged isolation controls. Direct jailer access to `/dev/kvm` remains blocked in WSL2, so use this stack for development only and keep generated-code execution gated on a supported standalone host.

## Linux validation
Run `uname -a`, `lscpu`, `egrep -c '(vmx|svm)' /proc/cpuinfo`, `ls -l /dev/kvm`, and `test -r /dev/kvm && test -w /dev/kvm`. Do not integrate Firecracker until KVM access is confirmed. Install pinned Firecracker and use jailer for production-like tests.
