#!/usr/bin/env bash
# Local, explicit CadQuery -> Gmsh -> SU2 8.6.0 wedge integration.
# This does not claim physics validation: the structured-grid shock extractor
# cannot grade the unstructured mesh produced by this pipeline.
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
[[ -n "$SU2_BIN" && -x "$SU2_BIN" ]] || { echo "SU2_CFD executable not found; set SU2_BIN. No solver was run." >&2; exit 2; }
if [[ "$SU2_BIN" != /* ]]; then SU2_BIN="$(command -v "$SU2_BIN")"; fi
if [[ "$WORKDIR" != /* ]]; then WORKDIR="$ROOT/$WORKDIR"; fi
mkdir -p "$WORKDIR"
WORKDIR="$(cd "$WORKDIR" && pwd)"
export PYTHONPATH="$ROOT/integration${PYTHONPATH:+:$PYTHONPATH}"

banner="$("$SU2_BIN" --help 2>&1 | head -1 || true)"
echo "$banner"
[[ "$banner" == *8.6.0* ]] || { echo "Refusing solver run: expected SU2 8.6.0 banner." >&2; exit 2; }

"$PYTHON" -m aeroforge_integration.cad_adapter --outdir "$WORKDIR/cad" --theta-deg "$THETA" > "$WORKDIR/geometry-summary.json"
"$PYTHON" -m aeroforge_integration.gmsh_adapter "$WORKDIR/cad/wedge.step" --outdir "$WORKDIR/mesh" --target-size-m "$SIZE" > "$WORKDIR/mesh-summary.json"
python3 "$ROOT/scripts/build-su2-wedge.py" --outdir "$WORKDIR" --mach "$MACH" --theta "$THETA"
cp "$WORKDIR/mesh/wedge.su2" "$WORKDIR/wedge.su2"

start=$(date +%s)
timeout "${AEROFORGE_SU2_TIMEOUT:-1800}" "$SU2_BIN" "$WORKDIR/wedge.cfg" > "$WORKDIR/su2.stdout.log" 2>&1 || {
  rc=$?
  echo "SU2_CFD exited $rc; preserving logs and generated inputs at $WORKDIR" >&2
  exit 3
}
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
cat > "$WORKDIR/solver.json" <<JSON
{
  "name": "SU2_CFD",
  "version_banner": $(printf '%s' "$banner" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))'),
  "expected_release": "8.6.0",
  "exit_code": 0,
  "elapsed_seconds": $(( $(date +%s) - start )),
  "physics_verification": "NOT_RUN_FOR_UNSTRUCTURED_GRID"
}
JSON
"$PYTHON" -m aeroforge_integration.postprocess "$WORKDIR/history.csv" --restart "$WORKDIR/restart.csv" --out "$WORKDIR/solver-summary.json"
"$PYTHON" - <<PY
import json
from pathlib import Path
p = Path("$WORKDIR/solver.json")
data = json.loads(p.read_text())
data["residual_summary"] = json.loads(Path("$WORKDIR/solver-summary.json").read_text())
p.write_text(json.dumps(data, indent=2) + "\\n")
PY
# Preserve the original generated design/mesh reports, the SU2 run products,
# and a hash manifest. The artifact bundle is explicitly NOT a validation pass.
"$PYTHON" -m aeroforge_integration.artifacts \
  --workdir "$WORKDIR" --geometry "$WORKDIR/cad/faces.json" \
  --mesh-gate "$WORKDIR/mesh/mesh-gate.json" --solver "$WORKDIR/solver.json" \
  --case "$WORKDIR/case.json" --out "$WORKDIR/aeroforge-run.zip"
echo "External solver process completed. No physics validation verdict was produced; see solver.json and manifest.json."
