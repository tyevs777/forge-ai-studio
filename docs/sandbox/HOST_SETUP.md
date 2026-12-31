# Linux Host Setup

## Known Windows workstation
Measured 2026-12-30: Lenovo 12LN000BUS; Intel 13th Gen Core i5-13420H (8 cores/12 threads); 16,805,761,024 bytes RAM (~16 GB); Samsung MZALQ512HBLU-00BL2 512 GB SSD; C: ~476 GiB total with ~200 GiB free; Windows 11 Pro build 26300; UEFI BIOS M4YKT1FA.

Hyper-V, HypervisorPlatform, VirtualMachinePlatform and WSL features are enabled; HypervisorPresent=True and VBS is running. `Win32_Processor` reports virtualization fields False because the active hypervisor masks them. WSL2 (WSL 3.0.5, kernel 6.18.58.1-microsoft-standard-WSL2) Ubuntu has VMX exposed, `kvm`/`kvm_intel` loaded with `nested=Y`, and `/dev/kvm` present as `root:kvm` with mode `crw-rw----`. The default WSL user `tyler` belongs to `kvm`, and read/write checks pass. WSL defaults: 12 vCPUs and ~7.7 GiB RAM; no `~/.wslconfig` exists. Host free RAM was ~2.1 GiB while Docker Desktop was running.

This is suitable for development and cautious single-VM experiments, not assumed concurrent workloads. WSL2 nested KVM is a validation path only; choose a standalone Linux host path before production-like Firecracker work. Do not repartition or install Linux before completing backup/recovery planning.

## Preflight
1. Back up Windows data and verify recovery media.
2. In WSL2 Ubuntu, confirm the user belongs to `kvm` and `/dev/kvm` read/write access passes.
3. Free memory (close Docker Desktop/other VMs) and set a `.wslconfig` memory limit suited to the 16 GB host if needed.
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

## Linux validation
Run `uname -a`, `lscpu`, `egrep -c '(vmx|svm)' /proc/cpuinfo`, `ls -l /dev/kvm`, and `test -r /dev/kvm && test -w /dev/kvm`. Do not integrate Firecracker until KVM access is confirmed. Install pinned Firecracker and use jailer for production-like tests.
