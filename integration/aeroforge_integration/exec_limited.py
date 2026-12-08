"""Exec a fixed integration command with conservative POSIX resource limits."""
from __future__ import annotations

import os
import resource
import sys


def main() -> None:
    if "--" not in sys.argv:
        raise SystemExit("usage: python -m aeroforge_integration.exec_limited -- COMMAND [ARG ...]")
    command = sys.argv[sys.argv.index("--") + 1 :]
    if not command or not os.path.isabs(command[0]):
        raise SystemExit("command must be an absolute executable path")
    resource.setrlimit(resource.RLIMIT_CPU, (3600, 3600))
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
