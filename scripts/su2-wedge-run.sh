#!/usr/bin/env bash
# Generate, run and grade the real SU2 8.6.0 structured-wedge verification case.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SU2_BIN="${SU2_BIN:-$(command -v SU2_CFD || true)}"
WORKDIR="build/su2-wedge"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --su2-bin) SU2_BIN="$2"; shift 2;;
    --workdir) WORKDIR="$2"; shift 2;;
    -h|--help)
      echo "Usage: $0 [--su2-bin /path/to/SU2_CFD] [--workdir build/su2-wedge]"
      exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

if [[ -z "$SU2_BIN" || ! -x "$SU2_BIN" ]]; then
  echo "MISSING executable SU2_CFD (set SU2_BIN or pass --su2-bin)" >&2
  exit 2
fi
if [[ "$SU2_BIN" != /* ]]; then
  SU2_BIN="$(cd "$(dirname "$SU2_BIN")" && pwd)/$(basename "$SU2_BIN")"
fi
if [[ "$WORKDIR" != /* ]]; then WORKDIR="$REPO_ROOT/$WORKDIR"; fi
for tool in python3 npx; do
  command -v "$tool" >/dev/null 2>&1 || { echo "MISSING $tool" >&2; exit 2; }
done

# SU2_CFD prints a release banner with --help; v8.6.0 does not implement
# --version.
banner="$("$SU2_BIN" --help 2>&1 | head -1 || true)"
echo "$banner"
if [[ "$banner" != *8.6.0* ]]; then
  echo "Refusing to grade: SU2_CFD banner does not identify release 8.6.0." >&2
  exit 2
fi

mkdir -p "$WORKDIR"
WORKDIR="$(cd "$WORKDIR" && pwd)"
python3 "$REPO_ROOT/scripts/build-su2-wedge.py" --outdir "$WORKDIR"

start=$(date +%s)
set +e
(cd "$WORKDIR" && "$SU2_BIN" wedge.cfg) 2>&1 | tee "$WORKDIR/su2.stdout.log"
solver_rc=${PIPESTATUS[0]}
set -e
if [[ $solver_rc -ne 0 ]]; then
  echo "SU2_CFD failed with exit code $solver_rc; see $WORKDIR/su2.stdout.log" >&2
  exit 3
fi
for file in history.csv restart.csv wedge.su2; do
  [[ -s "$WORKDIR/$file" ]] || { echo "MISSING or empty $WORKDIR/$file" >&2; exit 3; }
done
echo "SU2 completed in $(( $(date +%s) - start ))s; grading actual solver output."
cd "$REPO_ROOT"
npx tsx "$REPO_ROOT/scripts/check-su2-results.ts" \
  --workdir "$WORKDIR" --mesh wedge.su2 --mach 5.5 --theta 10
