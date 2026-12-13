#!/usr/bin/env python3
"""Print the deployment readiness report and fail on incomplete production config."""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "integration"))
from aeroforge_integration.config import Settings, readiness_report  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--allow-incomplete", action="store_true", help="report scaffold gaps without failing")
args = parser.parse_args()
report = readiness_report(Settings.from_env())
print(json.dumps(report, indent=2, sort_keys=True))
if not report["ready"] and not args.allow_incomplete:
    raise SystemExit(3)
