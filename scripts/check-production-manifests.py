#!/usr/bin/env python3
"""Validate production Kubernetes overlays fail closed before operator values exist."""
from __future__ import annotations

import argparse
from pathlib import Path
import re
import sys

try:
    import yaml
except ImportError:
    yaml = None

PLACEHOLDER = re.compile(r"REPLACE_WITH|example\.invalid|PLACEHOLDER", re.I)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path, nargs="?", default=Path("deploy/k8s/production"))
    parser.add_argument("--allow-placeholders", action="store_true")
    args = parser.parse_args()
    files = sorted(args.directory.glob("*.yaml"))
    if not files:
        print("no production YAML files found", file=sys.stderr)
        return 2
    failures: list[str] = []
    images = []
    for path in files:
        text = path.read_text(encoding="utf-8")
        if PLACEHOLDER.search(text):
            failures.append(f"{path}: unresolved operator placeholder")
        for line in text.splitlines():
            if re.match(r"\s+image:\s+", line):
                image = line.split(":", 1)[1].strip()
                images.append((path, image))
                if not re.search(r"@sha256:[0-9a-f]{64}$", image):
                    failures.append(f"{path}: container image is not pinned to a complete immutable digest: {image}")
        if yaml is not None:
            try:
                list(yaml.safe_load_all(text))
            except yaml.YAMLError as exc:
                failures.append(f"{path}: invalid YAML: {exc}")
    if not images:
        failures.append("no container images found")
    if failures:
        print("production manifests: INCOMPLETE" if args.allow_placeholders else "production manifests: FAIL")
        for failure in failures:
            print(f"- {failure}")
        return 0 if args.allow_placeholders else 1
    print(f"production manifests: PASS ({len(files)} YAML files, {len(images)} digest-pinned images)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
