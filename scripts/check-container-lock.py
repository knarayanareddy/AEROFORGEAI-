#!/usr/bin/env python3
"""Fail-closed validation for the operator-resolved runner image lock.

Usage:
  python scripts/check-container-lock.py integration/container/image-lock.json

The repository only carries an unresolved example. A release pipeline must pass
an operator-maintained lock with an immutable image digest, base digest, SBOM,
scan, and signed provenance paths.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")
PLACEHOLDER = re.compile(r"REPLACE|EXAMPLE|TODO|UNRESOLVED|example\.invalid", re.I)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("lock", type=Path)
    parser.add_argument("--allow-unresolved", action="store_true")
    args = parser.parse_args()
    data = json.loads(args.lock.read_text(encoding="utf-8"))
    failures: list[str] = []

    image = str(data.get("image", ""))
    base = str(data.get("base_image", ""))
    if not re.search(r"@sha256:[0-9a-f]{64}$", image) or PLACEHOLDER.search(image):
        failures.append("image must be an approved repository@sha256:<64 lowercase hex> reference")
    if "@sha256:" not in base or PLACEHOLDER.search(base):
        failures.append("base_image must include the resolved immutable digest")
    else:
        digest = base.rsplit("@", 1)[-1]
        if not DIGEST.fullmatch(digest):
            failures.append("base_image digest is not a 64-character lowercase SHA-256")

    su2 = data.get("su2", {})
    if su2.get("version") != "8.6.0":
        failures.append("SU2 version must remain 8.6.0 for this runner contract")
    if not re.fullmatch(r"[0-9a-f]{64}", str(su2.get("archive_sha256", ""))):
        failures.append("SU2 archive_sha256 is missing or malformed")

    for field in ("sbom", "vulnerability_scan", "signed_provenance"):
        value = str(data.get(field, ""))
        is_external_reference = "://" in value
        if not value or PLACEHOLDER.search(value) or (not is_external_reference and not Path(value).is_file()):
            failures.append(f"{field} must point to retained operator evidence")

    if failures and not args.allow_unresolved:
        print("container lock: FAIL")
        for failure in failures:
            print(f"- {failure}")
        return 1
    if failures:
        print("container lock: INCOMPLETE (allowed for scaffold validation)")
        for failure in failures:
            print(f"- {failure}")
        return 0
    print("container lock: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
