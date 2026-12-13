"""Production worker entrypoint placeholder with fail-closed startup semantics.

The SQL claim/recovery functions live in `integration/migrations/001_initial.sql`.
This process must not execute solver jobs until the operator supplies a reviewed
PostgreSQL adapter and an isolated runner implementation. Starting with a local
SQLite database here would create a false production guarantee.
"""
from __future__ import annotations

from .config import Settings, require_production


def main() -> None:
    settings = require_production(Settings.from_env())
    raise SystemExit(
        "durable worker adapter is not enabled; apply migrations, configure the "
        "PostgreSQL claim loop/object store, and complete the sandbox review before starting workers"
    )


if __name__ == "__main__":
    main()
