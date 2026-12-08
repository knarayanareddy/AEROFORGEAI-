#!/usr/bin/env bash
#
# Run the Phase 3 case through a real SU2_CFD binary and collect the results.
#
# The default Phase 2 inlet now runs with segmented boundary faces and explicit
# supersonic inlet/outlet BCs. The first-order case reaches the residual target
# and passes restart-topology checks, but no inlet shock-accuracy verdict is
# claimed; higher-order convergence remains open. The separate wedge benchmark
# has its own 2% physics gate in scripts/su2-wedge-run.sh.
#
# Usage:
#   ./scripts/su2-run.sh --su2-bin /path/to/SU2_CFD --workdir build/su2-run
#   ./scripts/su2-run.sh --check          # verify prerequisites only, run nothing
#
# Optional mesh/refinement controls passed to the builder:
#   SU2_NX=180 SU2_NY=90 SU2_J_SPACING=uniform SU2_ITERATIONS=15000 ./scripts/su2-run.sh ...
# Defaults remain 120×60, cosine j-spacing, and 10000 iterations.
#
# Exit codes: 0 ok, 2 prerequisites missing, 3 SU2 failed.
set -euo pipefail

# Resolve the repository root from this script's own location, so the harness
# works regardless of the --workdir passed. A relative ../scripts path breaks as
# soon as the workdir is more than one level deep, which the documented default
# (build/su2-run) already is.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILDER="${REPO_ROOT}/scripts/build-su2-case.ts"
CHECKER="${REPO_ROOT}/scripts/check-su2-results.ts"

SU2_BIN="${SU2_BIN:-$(command -v SU2_CFD || true)}"
# SU2_CFD needs the SU2_RUN path set to find its config templates and the
# mesh-file tools on some builds. The wrapper passes it through if it is set.
WORKDIR="build/su2-run"
CHECK_ONLY=0
NPROCS="${NPROCS:-1}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --su2-bin) SU2_BIN="$2"; shift 2;;
    --workdir) WORKDIR="$2"; shift 2;;
    --nprocs)  NPROCS="$2"; shift 2;;
    --check)   CHECK_ONLY=1; shift;;
    -h|--help) sed -n '2,20p' "$0"; exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

hr() { printf '%s\n' "────────────────────────────────────────────────────────"; }

hr
echo " AeroForge · SU2 run harness"
hr

# ── Prerequisites ────────────────────────────────────────────────────────────
fail=0

if [[ -z "$SU2_BIN" ]]; then
  echo "MISSING  SU2_CFD binary (set --su2-bin or SU2_BIN)"
  fail=1
else
  echo "ok       SU2_CFD: $SU2_BIN"
  # SU2 8.6.0 reports its banner with --help (not --version).
  version_line="$("$SU2_BIN" --help 2>&1 | head -1 | tr -d '\r' || true)"
  echo "         $version_line"
  case "$version_line" in
    *8.6.0*) echo "ok       version matches the schema tag (v8.6.0)";;
    *) echo "WARN     version is not obviously 8.6.0 - oracle/su2_schema.json may not apply";;
  esac
fi

for tool in npx; do
  if command -v "$tool" >/dev/null 2>&1; then echo "ok       $tool"; else echo "MISSING  $tool"; fail=1; fi
done

# Check the scripts the harness depends on, by absolute path. Failing here with
# a clear message beats failing after SU2 has already run.
for f in "$BUILDER" "$CHECKER"; do
  if [[ -f "$f" ]]; then
    echo "ok       $(basename "$f")"
  else
    echo "MISSING  $f"
    fail=1
  fi
done

if [[ $NPROCS -gt 1 ]]; then
  if command -v mpiexec >/dev/null 2>&1; then
    echo "ok       mpiexec (will run on $NPROCS ranks)"
  else
    echo "MISSING  mpiexec but --nprocs=$NPROCS"
    fail=1
  fi
fi

if [[ $fail -ne 0 ]]; then
  hr
  echo "Prerequisites missing; nothing was run."
  echo "See docs/phase-5-integration.md §2 for how to obtain SU2 v8.6.0."
  exit 2
fi

if [[ $CHECK_ONLY -eq 1 ]]; then
  hr
  echo "Prerequisite check passed. Nothing was run (--check)."
  exit 0
fi

# ── Build the case and mesh ──────────────────────────────────────────────────
hr
echo "Generating the case and mesh from the Phase 3 generators"
# build-su2-case.ts writes inlet.cfg and inlet.su2 into the CWD, so it is run
# from the workdir with an absolute script path.
mkdir -p "$WORKDIR"
( cd "$WORKDIR" && npx tsx "$BUILDER" ) || {
  echo "Case generation failed; nothing was run." >&2
  exit 2
}
for f in inlet.cfg inlet.su2; do
  [[ -f "$WORKDIR/$f" ]] || { echo "MISSING $WORKDIR/$f after generation" >&2; exit 2; }
done

# ── Run ──────────────────────────────────────────────────────────────────────
hr
echo "Running SU2_CFD"
# SU2 writes its outputs into the directory it is started from. Run from the
# workdir so nothing lands in the repository root; .gitignore covers the
# artefact names regardless.
start=$(date +%s)
set +e
if [[ $NPROCS -gt 1 ]]; then
  ( cd "$WORKDIR" && mpiexec -n "$NPROCS" "$SU2_BIN" inlet.cfg ) 2>&1 | tee "$WORKDIR/su2.stdout.log"
  rc=${PIPESTATUS[0]}
else
  ( cd "$WORKDIR" && "$SU2_BIN" inlet.cfg ) 2>&1 | tee "$WORKDIR/su2.stdout.log"
  rc=${PIPESTATUS[0]}
fi
set -e
dur=$(( $(date +%s) - start ))

hr
if [[ $rc -ne 0 ]]; then
  echo "SU2 failed with exit code $rc after ${dur}s."
  echo "The console log is at $WORKDIR/su2.stdout.log."
  exit 3
fi
echo "SU2 finished in ${dur}s."

# ── What did it actually write? ──────────────────────────────────────────────
# Assert on the files rather than assuming: the case requests
# OUTPUT_FILES= (RESTART_ASCII, PARAVIEW_ASCII, SURFACE_CSV), and RESTART_ASCII
# is written through CSU2FileWriter whose extension is .csv (v8.6.0
# CSU2FileWriter.cpp:30). If SU2 ever changes that, this check is where it shows.
hr
echo "Artefacts:"
missing=0
for f in history.csv restart.csv; do
  if [[ -f "$WORKDIR/$f" ]]; then
    printf "ok       %-20s %8s bytes\n" "$f" "$(wc -c < "$WORKDIR/$f")"
  else
    printf "MISSING  %-20s\n" "$f"
    missing=1
  fi
done
# Non-fatal, but worth stating: Paraview and surface files are byproducts here.
ls -1 "$WORKDIR" | sed 's/^/         /'

hr
if [[ $missing -ne 0 ]]; then
  echo "SU2 exited 0 but did not write the files this project parses."
  echo "Check OUTPUT_FILES in inlet.cfg and the console log."
  exit 3
fi

hr
echo "Parsing actual inlet output and verifying restart order/topology (no shock-angle verdict here)."
npx tsx "$CHECKER" --workdir "$WORKDIR" --mesh inlet.su2 --topology-only
echo "Phase 2 first-order solver run and topology check passed; inlet shock accuracy remains ungraded."
