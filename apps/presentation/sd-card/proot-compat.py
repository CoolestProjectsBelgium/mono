#!/usr/bin/env python3
"""Run a command with newer path system calls failing with ENOSYS.

build-image.sh runs the image's arm64 programs under proot, and Debian's
proot (5.1) doesn't translate paths in system calls newer than it. The one
that matters is faccessat2 -- glibc's access()/faccessat(), used by the
shell's `test -x`, ldd, sort FILE and more: proot passes the guest path to
the host untranslated, so files that exist look missing. That silently broke
mkinitramfs (hooks skipped as "not executable", no libraries copied for
e2fsck, the module list lost). With ENOSYS, qemu-user and glibc fall back to
the older calls (faccessat, openat, fchmodat), which proot translates.

statx is deliberately NOT filtered: systemd's own path code aborts on the
statx fallback (systemctl, systemd-tmpfiles in package scripts). Untouched,
statx only breaks coreutils' ls/stat on some paths, which the bake doesn't
rely on. Needs no privileges: a process may always install a seccomp filter
on itself after setting no_new_privs.

Usage: proot-compat.py COMMAND [ARGS...]
"""

import ctypes
import os
import struct
import sys

PR_SET_NO_NEW_PRIVS = 38
PR_SET_SECCOMP = 22
SECCOMP_MODE_FILTER = 2
SECCOMP_RET_ALLOW = 0x7FFF0000
SECCOMP_RET_ERRNO = 0x00050000
ENOSYS = 38

# seccomp_data: nr at offset 0, arch at offset 4.
BPF_LD_W_ABS = 0x20
BPF_JEQ_K = 0x15
BPF_RET_K = 0x06

# openat2 (437), faccessat2 (439) and fchmodat2 (452) have the same number
# on both host architectures: x86_64 (Intel/AMD) and aarch64 (Apple Silicon).
CALLS = (437, 439, 452)
ARCHES = (
    0xC000003E,  # AUDIT_ARCH_X86_64
    0xC00000B7,  # AUDIT_ARCH_AARCH64
)


def program():
    n = len(CALLS)
    deny = SECCOMP_RET_ERRNO | ENOSYS
    insns = []
    for arch in ARCHES:
        # if arch != this: jump past this block (n + 3 instructions)
        insns.append((BPF_LD_W_ABS, 0, 0, 4))
        insns.append((BPF_JEQ_K, 0, n + 3, arch))
        insns.append((BPF_LD_W_ABS, 0, 0, 0))
        for i, nr in enumerate(CALLS):
            # match: jump to the deny return (past the remaining checks + allow)
            insns.append((BPF_JEQ_K, n - i, 0, nr))
        insns.append((BPF_RET_K, 0, 0, SECCOMP_RET_ALLOW))
        insns.append((BPF_RET_K, 0, 0, deny))
    insns.append((BPF_RET_K, 0, 0, SECCOMP_RET_ALLOW))
    return insns


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    insns = program()
    buf = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *i) for i in insns))

    class SockFprog(ctypes.Structure):
        _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]

    prog = SockFprog(len(insns), ctypes.cast(buf, ctypes.c_void_p))
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        sys.exit(f"proot-compat: prctl(NO_NEW_PRIVS) failed: {os.strerror(ctypes.get_errno())}")
    if libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.byref(prog), 0, 0) != 0:
        sys.exit(f"proot-compat: prctl(SECCOMP) failed: {os.strerror(ctypes.get_errno())}")
    os.execvp(sys.argv[1], sys.argv[1:])


if __name__ == "__main__":
    main()
