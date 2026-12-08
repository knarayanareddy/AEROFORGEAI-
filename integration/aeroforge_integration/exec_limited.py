"""Exec a fixed integration command with conservative POSIX resource limits."""
from __future__ import annotations

import os
import platform
import resource
import sys

# The job server enforces a wall-clock budget of AEROFORGE_SU2_TIMEOUT + 120 s
# before terminating the pipeline (see server.py). Deriving the CPU limit from
# the same setting keeps the two bounds consistent for every operator-configured
# timeout: the server wall timeout remains the binding constraint for the
# single-process-at-a-time pipeline chain, and the CPU limit is a backstop
# above it rather than an unrelated constant that can contradict the config
# in either direction (never binding at small timeouts, spuriously binding
# at large ones).
_TIMEOUT_MIN = 30
_TIMEOUT_MAX = 7200
_TIMEOUT_DEFAULT = 1800
_SERVER_GRACE_SECONDS = 120


def cpu_limit_seconds() -> tuple[int, int]:
    """(soft, hard) RLIMIT_CPU seconds derived from AEROFORGE_SU2_TIMEOUT.

    The server validates the same variable in [30, 7200] and refuses to spawn
    at all outside it; clamping/falling back here is defence in depth for
    direct invocation, not a second policy.
    """
    try:
        timeout = int(os.getenv("AEROFORGE_SU2_TIMEOUT", "") or _TIMEOUT_DEFAULT)
    except ValueError:
        timeout = _TIMEOUT_DEFAULT
    timeout = min(max(timeout, _TIMEOUT_MIN), _TIMEOUT_MAX)
    wall = timeout + _SERVER_GRACE_SECONDS
    return wall, wall + timeout


def _try_setrlimit(name: str, limits: tuple[int, int]) -> None:
    """Apply a limit, warning (not crashing) if the platform refuses it.

    Some platforms reject RLIMIT_AS outright (macOS) or refuse to lower hard
    limits below the current setting. A refused limit must never be reported
    as applied: the warning goes to stderr, which the job server captures in
    the job log, so the gap is visible in the evidence bundle.
    """
    if not hasattr(resource, name):
        return
    try:
        resource.setrlimit(getattr(resource, name), limits)
    except (ValueError, OSError) as exc:
        print(f"warning: could not set {name} to {limits}: {exc}", file=sys.stderr)


def main() -> None:
    if "--" not in sys.argv:
        raise SystemExit("usage: python -m aeroforge_integration.exec_limited -- COMMAND [ARG ...]")
    command = sys.argv[sys.argv.index("--") + 1 :]
    if not command or not os.path.isabs(command[0]):
        raise SystemExit("command must be an absolute executable path")
    cpu_soft, cpu_hard = cpu_limit_seconds()
    _try_setrlimit("RLIMIT_CPU", (cpu_soft, cpu_hard))
    _try_setrlimit("RLIMIT_FSIZE", (2 * 1024**3, 2 * 1024**3))
    _try_setrlimit("RLIMIT_NOFILE", (256, 256))
    _try_setrlimit("RLIMIT_CORE", (0, 0))
    _try_setrlimit("RLIMIT_AS", (8 * 1024**3, 8 * 1024**3))
    if platform.system() == "Linux":
        # RLIMIT_NPROC counts per-UID processes, not per-process trees, so a
        # low cap makes fork impossible for busy users on macOS. Apply the
        # bound only where it behaves as designed; wall-clock + killpg remain
        # the cleanup mechanism elsewhere.
        _try_setrlimit("RLIMIT_NPROC", (64, 64))
    else:
        print("warning: RLIMIT_NPROC not lowered on this platform (per-UID accounting would break fork)", file=sys.stderr)
    os.execvpe(command[0], command, os.environ.copy())


if __name__ == "__main__":
    main()
