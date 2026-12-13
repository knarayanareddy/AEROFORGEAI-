#!/usr/bin/env bash
# Local, explicit CadQuery -> Gmsh -> SU2 8.6.0 wedge integration.
# This does not claim physics validation: restart/mesh topology is verified
# against actual coordinates (hard gate), and the unstructured extractor runs
# as an uncalibrated diagnostic whose physics status stays NOT_RUN until a
# real wedge result calibrates it (WP1, blocked on the WP0 runner).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON="${PYTHON:-python3}"
SU2_BIN="${SU2_BIN:-$(command -v SU2_CFD || true)}"
WORKDIR="$ROOT/build/integration-wedge"
THETA=10
MACH=5.5
SIZE=0.04
while (($#)); do
  case "$1" in
    --workdir) WORKDIR="$2"; shift 2;;
    --su2-bin) SU2_BIN="$2"; shift 2;;
    --theta-deg) THETA="$2"; shift 2;;
    --mach) MACH="$2"; shift 2;;
    --target-size-m) SIZE="$2"; shift 2;;
    -h|--help)
      echo "Usage: $0 [--workdir DIR] [--su2-bin PATH] [--theta-deg 10] [--mach 5.5] [--target-size-m 0.04]"
      echo "Requires the integration[cad] Python extra and SU2_CFD 8.6.0."
      exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done
[[ -n "$SU2_BIN" ]] || { echo "SU2_CFD executable not found; set SU2_BIN. No solver was run." >&2; exit 2; }
# Absolutize relative paths against the caller's cwd: the solver is launched
# from inside the workdir, so a relative --su2-bin would not survive the cd.
if [[ "$SU2_BIN" != /* ]]; then
  if [[ -f "$SU2_BIN" ]]; then
    SU2_BIN="$(pwd)/$SU2_BIN"
  elif command -v "$SU2_BIN" >/dev/null 2>&1; then
    SU2_BIN="$(command -v "$SU2_BIN")"
  else
    echo "SU2_CFD executable not found: $SU2_BIN" >&2
    exit 2
  fi
fi
[[ -x "$SU2_BIN" ]] || { echo "SU2_CFD executable not found or not executable: $SU2_BIN" >&2; exit 2; }
if [[ "$WORKDIR" != /* ]]; then WORKDIR="$ROOT/$WORKDIR"; fi
mkdir -p "$WORKDIR"
WORKDIR="$(cd "$WORKDIR" && pwd)"
export PYTHONPATH="$ROOT/integration${PYTHONPATH:+:$PYTHONPATH}"

banner="$("$SU2_BIN" --help 2>&1 | head -1 || true)"
echo "$banner"
[[ "$banner" == *8.6.0* ]] || { echo "Refusing solver run: expected SU2 8.6.0 banner." >&2; exit 2; }

"$PYTHON" -m aeroforge_integration.cad_adapter --outdir "$WORKDIR/cad" --theta-deg "$THETA" > "$WORKDIR/geometry-summary.json"
"$PYTHON" -m aeroforge_integration.gmsh_adapter "$WORKDIR/cad/wedge.step" --outdir "$WORKDIR/mesh" --target-size-m "$SIZE" > "$WORKDIR/mesh-summary.json"
"$PYTHON" "$ROOT/scripts/build-su2-wedge.py" --outdir "$WORKDIR" --mach "$MACH" --theta "$THETA"
cp "$WORKDIR/mesh/wedge.su2" "$WORKDIR/wedge.su2"

# Portable bounded wait: GNU `timeout` when available (Linux), otherwise a bash
# watchdog with kill/term/kill escalation (macOS has no timeout by default).
run_with_timeout() {
  local seconds="$1"; shift
  if command -v timeout >/dev/null 2>&1; then
    timeout "$seconds" "$@"
    return $?
  fi
  "$@" &
  local pid=$!
  local elapsed=0
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    elapsed=$((elapsed + 1))
    if (( elapsed >= seconds )); then
      kill -TERM "$pid" 2>/dev/null
      local i=0
      while kill -0 "$pid" 2>/dev/null && (( i < 20 )); do
        sleep 0.5
        i=$((i + 1))
      done
      kill -KILL "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null
      return 124
    fi
  done
  wait "$pid"
  return $?
}

start=$(date +%s)
rc=0
# SU2 resolves MESH_FILENAME and the outputs it writes relative to its working
# directory, so the run must happen from inside the workdir.
( cd "$WORKDIR" && run_with_timeout "${AEROFORGE_SU2_TIMEOUT:-1800}" "$SU2_BIN" "wedge.cfg" ) > "$WORKDIR/su2.stdout.log" 2>&1 || rc=$?
elapsed=$(( $(date +%s) - start ))
# Record the solver's actual exit status before any fail-closed exit, so a
# failed run still leaves an honest solver.json beside its preserved logs.
cat > "$WORKDIR/solver.json" <<JSON
{
  "name": "SU2_CFD",
  "version_banner": $(printf '%s' "$banner" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))'),
  "expected_release": "8.6.0",
  "exit_code": $rc,
  "elapsed_seconds": $elapsed,
  "physics_verification": "NOT_RUN_FOR_UNSTRUCTURED_GRID"
}
JSON
if [[ $rc -ne 0 ]]; then
  echo "SU2_CFD exited $rc; preserving logs and generated inputs at $WORKDIR (no bundle produced)" >&2
  exit 3
fi
[[ -s "$WORKDIR/history.csv" ]] || { echo "SU2 exited 0 but history.csv is missing/empty." >&2; exit 3; }
[[ -s "$WORKDIR/restart.csv" ]] || { echo "SU2 exited 0 but restart.csv is missing/empty." >&2; exit 3; }

cat > "$WORKDIR/case.json" <<JSON
{
  "schema": "aeroforge.external-wedge-case.v1",
  "geometry": "2d-oblique-wedge",
  "mach": $MACH,
  "theta_deg": $THETA,
  "target_mesh_size_m": $SIZE,
  "mesh_format": "SU2 unstructured linear triangles",
  "boundary_markers": ["inlet", "outlet", "farfield", "wall"]
}
JSON
"$PYTHON" -m aeroforge_integration.postprocess "$WORKDIR/history.csv" --restart "$WORKDIR/restart.csv" --out "$WORKDIR/solver-summary.json"
# Hard topology gate: restart rows must match this mesh by PointID and actual
# coordinates (never row order). On mismatch the diagnostics step writes
# topology-summary.json and exits 3; no bundle is produced for a restart that
# does not belong to this mesh.
"$PYTHON" -m aeroforge_integration.pipeline_diagnostics "$WORKDIR/wedge.su2" "$WORKDIR/restart.csv" --outdir "$WORKDIR" > "$WORKDIR/diagnostics.stdout.log" || {
  echo "Restart/mesh topology verification failed; no bundle produced. See topology-summary.json in $WORKDIR." >&2
  exit 3
}
"$PYTHON" - <<PY
import json
from pathlib import Path
p = Path("$WORKDIR/solver.json")
data = json.loads(p.read_text())
data["residual_summary"] = json.loads(Path("$WORKDIR/solver-summary.json").read_text())
data["unstructured_summary"] = json.loads(Path("$WORKDIR/unstructured-summary.json").read_text())
data["physics_verification"] = json.loads(Path("$WORKDIR/verification.json").read_text())["status"]
p.write_text(json.dumps(data, indent=2) + "\\n")
PY
"$PYTHON" - <<PY
import json
import os
from pathlib import Path
import re
identity = os.environ.get("AEROFORGE_RUNNER_IDENTITY", "UNRECORDED")
identity_path = Path(identity)
identity_record = None
identity_status = "MISSING"
if identity not in {"", "UNRECORDED"} and identity_path.is_file():
    try:
        parsed = json.loads(identity_path.read_text())
        if isinstance(parsed, dict):
            identity_record = parsed
            identity_status = "RECORDED"
        else:
            identity_record = {"path": str(identity_path), "status": "MALFORMED"}
    except (OSError, json.JSONDecodeError):
        identity_record = {"path": str(identity_path), "status": "MALFORMED"}
image_digest = os.environ.get("AEROFORGE_IMAGE_DIGEST", "UNRECORDED")
image_ok = bool(re.fullmatch(r"sha256:[0-9a-f]{64}", image_digest))
if identity_record is None:
    identity_record = {"path": str(identity_path), "status": identity_status}
Path("$WORKDIR/runtime-provenance.json").write_text(json.dumps({
    "image_digest": image_digest,
    "runner_identity": identity_record,
    "provenance_status": "RECORDED" if identity_status == "RECORDED" and image_ok else "INCOMPLETE",
}, indent=2) + "\\n")
PY
# Preserve the original generated design/mesh reports, the SU2 run products,
# the topology/diagnostic summaries, and a hash manifest. The verification
# record attached here is the extractor's own NOT_RUN status (uncalibrated);
# the artifact bundle is explicitly NOT a validation pass.
"$PYTHON" -m aeroforge_integration.artifacts \
  --workdir "$WORKDIR" --geometry "$WORKDIR/cad/faces.json" \
  --mesh-gate "$WORKDIR/mesh/mesh-gate.json" --solver "$WORKDIR/solver.json" \
  --case "$WORKDIR/case.json" --verification "$WORKDIR/verification.json" \
  --runtime "$WORKDIR/runtime-provenance.json" \
  --out "$WORKDIR/aeroforge-run.zip"
echo "External solver process completed. Restart/mesh topology verified against coordinates; physics verification remains NOT_RUN (see verification.json). No physics validation verdict was produced; see solver.json and manifest.json."
