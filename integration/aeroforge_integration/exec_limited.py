"""Exec a fixed integration command with conservative POSIX resource limits."""
from __future__ import annotations

import os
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


def main() -> None:
    if "--" not in sys.argv:
        raise SystemExit("usage: python -m aeroforge_integration.exec_limited -- COMMAND [ARG ...]")
    command = sys.argv[sys.argv.index("--") + 1 :]
    if not command or not os.path.isabs(command[0]):
        raise SystemExit("command must be an absolute executable path")
    cpu_soft, cpu_hard = cpu_limit_seconds()
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_soft, cpu_hard))
    resource.setrlimit(resource.RLIMIT_FSIZE, (2 * 1024**3, 2 * 1024**3))
    resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if hasattr(resource, "RLIMIT_AS"):
        resource.setrlimit(resource.RLIMIT_AS, (8 * 1024**3, 8 * 1024**3))
    if hasattr(resource, "RLIMIT_NPROC"):
        resource.setrlimit(resource.RLIMIT_NPROC, (64, 64))
    os.execvpe(command[0], command, os.environ.copy())


if __name__ == "__main__":
    main()
