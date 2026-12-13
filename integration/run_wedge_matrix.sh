#!/usr/bin/env bash
# Execute the same external CAD -> Gmsh -> SU2 case at multiple mesh sizes.
#
# This is a fail-closed evidence gate: it preserves every run directory, writes
# a matrix summary even when one run fails, and exits non-zero unless every run
# has topology, residual, and calibrated physics PASS plus immutable runtime
# provenance. It does not turn missing evidence into a pass.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PIPELINE="$ROOT/integration/run_wedge_pipeline.sh"
PYTHON="${PYTHON:-python3}"
RUN_ROOT="$ROOT/build/integration-wedge-matrix"
SIZES="0.08,0.04"
SU2_BIN="${SU2_BIN:-}"
MACH=5.5
THETA=10
while (($#)); do
  case "$1" in
    --workdir-root) RUN_ROOT="$2"; shift 2;;
    --sizes) SIZES="$2"; shift 2;;
    --su2-bin) SU2_BIN="$2"; shift 2;;
    --mach) MACH="$2"; shift 2;;
    --theta-deg) THETA="$2"; shift 2;;
    -h|--help)
      cat <<'HELP'
Usage: run_wedge_matrix.sh [options]
  --workdir-root DIR   root directory for retained run evidence
  --sizes CSV           distinct target sizes, default 0.08,0.04
  --su2-bin PATH        SU2_CFD 8.6.0 executable
  --mach VALUE          fixed Mach number, default 5.5
  --theta-deg VALUE     fixed wedge angle, default 10
HELP
      exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

if [[ "$RUN_ROOT" != /* ]]; then RUN_ROOT="$ROOT/$RUN_ROOT"; fi
mkdir -p "$RUN_ROOT"
export PYTHONPATH="$ROOT/integration${PYTHONPATH:+:$PYTHONPATH}"

# Validate and canonicalize sizes before running anything.
size_output=$(SIZES="$SIZES" "$PYTHON" - <<'PY'
import math
import os
values = []
for raw in os.environ["SIZES"].split(","):
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise SystemExit("mesh sizes must be numeric") from exc
    if not math.isfinite(value) or not (value > 0):
        raise SystemExit("mesh sizes must be finite and positive")
    if value not in values:
        values.append(value)
if len(values) < 2:
    raise SystemExit("the evidence gate requires at least two distinct mesh sizes")
for value in values:
    print(f"{value:.12g}")
PY
) || exit 2
mapfile -t SIZE_LIST <<<"$size_output"

records=()
for size in "${SIZE_LIST[@]}"; do
  slug="size-${size//./p}"
  workdir="$RUN_ROOT/$slug"
  mkdir -p "$workdir"
  echo "[matrix] running target size $size in $workdir"
  if [[ -n "$SU2_BIN" ]]; then
    SU2_BIN="$SU2_BIN" "$PIPELINE" --workdir "$workdir" --su2-bin "$SU2_BIN" --mach "$MACH" --theta-deg "$THETA" --target-size-m "$size" >"$workdir/matrix-run.log" 2>&1
    rc=$?
  else
    "$PIPELINE" --workdir "$workdir" --mach "$MACH" --theta-deg "$THETA" --target-size-m "$size" >"$workdir/matrix-run.log" 2>&1
    rc=$?
  fi
  records+=("$size:$rc:$workdir")
  echo "[matrix] target size $size exit $rc"
done

export MATRIX_ROOT="$RUN_ROOT"
export MATRIX_RECORDS="$(printf '%s\n' "${records[@]}")"
export MATRIX_MACH="$MACH"
export MATRIX_THETA="$THETA"
"$PYTHON" - <<'PY'
import hashlib
import json
import os
from pathlib import Path
from datetime import datetime, timezone

from aeroforge_integration.evidence import inspect_run
from aeroforge_integration.provenance import runtime_is_complete

root = Path(os.environ["MATRIX_ROOT"]).resolve()
rows = []
for line in os.environ["MATRIX_RECORDS"].splitlines():
    if not line:
        continue
    size, rc, path = line.split(":", 2)
    workdir = Path(path)
    manifest = workdir / "manifest.json"
    verification = workdir / "verification.json"
    solver = workdir / "solver.json"
    topology = workdir / "topology-summary.json"
    def load(path):
        try:
            return json.loads(path.read_text())
        except (OSError, json.JSONDecodeError):
            return None
    row = {
        "target_mesh_size_m": float(size),
        "pipeline_exit_code": int(rc),
        "workdir": str(workdir),
        "manifest_present": manifest.is_file(),
        "manifest_sha256": hashlib.sha256(manifest.read_bytes()).hexdigest() if manifest.is_file() else None,
        "verification": load(verification),
        "solver": load(solver),
        "topology": load(topology),
        "evidence": inspect_run(workdir),
    }
    rows.append(row)

identity_value = os.getenv("AEROFORGE_RUNNER_IDENTITY", "UNRECORDED")
identity_path = Path(identity_value)
identity_record = None
if identity_value not in {"", "UNRECORDED"} and identity_path.is_file():
    try:
        parsed = json.loads(identity_path.read_text())
        if isinstance(parsed, dict):
            identity_record = parsed
    except (OSError, json.JSONDecodeError):
        identity_record = None
runtime = {
    "image_digest": os.getenv("AEROFORGE_IMAGE_DIGEST", "UNRECORDED"),
    "runner_identity": identity_record or {"path": identity_value, "status": "MISSING"},
    "provenance_status": "RECORDED" if identity_record is not None else "INCOMPLETE",
}
passed = (
    len(rows) >= 2
    and len({row["target_mesh_size_m"] for row in rows}) >= 2
    and all(row["pipeline_exit_code"] == 0 for row in rows)
    and runtime_is_complete(runtime)
    and all(row["evidence"]["passed"] for row in rows)
)
summary = {
    "schema": "aeroforge.wedge-matrix.v1",
    "created_utc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    "fixed_case": {"mach": float(os.environ["MATRIX_MACH"]), "theta_deg": float(os.environ["MATRIX_THETA"])},
    "runtime": runtime,
    "runs": rows,
    "mesh_sensitivity": "REQUIRED_TWO_GRID_COMPARISON",
    "status": "PASSED" if passed else "BLOCKED",
    "passed": passed,
    "limitations": [
        "The matrix is not a physics verdict unless each run carries a calibrated verification.json with PASSED.",
        "An exit code, topology result, or residual result alone is insufficient.",
        "UNRECORDED runtime identity is always a production-gate failure.",
    ],
}
(root / "matrix-summary.json").write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n")
print(json.dumps({"matrix_summary": str(root / "matrix-summary.json"), "status": summary["status"]}, indent=2))
raise SystemExit(0 if passed else 3)
PY
