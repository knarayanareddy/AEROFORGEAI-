#!/usr/bin/env bash
# Submit the inlet case to Slurm and wait for it to finish.
#
# UNTESTED against a real controller. See README.md.
#
# Usage:
#   ./deploy/slurm/submit.sh --env-file "$HOME/.config/aeroforge/slurm-env.sh" --case-dir build/su2-run
#   ./deploy/slurm/submit.sh --partition <site-partition> --case-dir build/su2-run
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
BATCH_SCRIPT="${SCRIPT_DIR}/su2-inlet.sbatch"
PARTITION=""
CLI_CASE_DIR=""
ENV_FILE="${AEROFORGE_SLURM_ENV_FILE:-}"
DRY_RUN=0
POLL=30

while [[ $# -gt 0 ]]; do
  case "$1" in
    --partition) PARTITION="$2"; shift 2;;
    --case-dir)  CLI_CASE_DIR="$2"; shift 2;;
    --env-file)  ENV_FILE="$2"; shift 2;;
    --dry-run)   DRY_RUN=1; shift;;
    --poll)      POLL="$2"; shift 2;;
    -h|--help)   sed -n '2,14p' "$0"; exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

if [[ -n "$ENV_FILE" ]]; then
  if [[ "${AEROFORGE_SLURM_ENV_LOADED:-0}" != 1 || "${AEROFORGE_SLURM_ENV_FILE:-}" != "$ENV_FILE" ]]; then
    # This is deliberately an explicit user-supplied file: site module names
    # and install paths cannot be guessed by the repository.
    # shellcheck source=/dev/null
    source "${SCRIPT_DIR}/load-shell.sh" "$ENV_FILE"
  fi
elif [[ "${AEROFORGE_SLURM_ENV_LOADED:-0}" != 1 ]]; then
  # shellcheck source=/dev/null
  source "${SCRIPT_DIR}/load-shell.sh"
fi
CASE_DIR="${CLI_CASE_DIR:-${CASE_DIR:-build/su2-run}}"

[[ "$POLL" =~ ^[1-9][0-9]*$ ]] || { echo "--poll must be a positive integer number of seconds" >&2; exit 2; }

command -v sbatch >/dev/null 2>&1 || {
  echo "sbatch is not on PATH. This shell has no Slurm client/controller access." >&2
  echo "Nothing was submitted. Load deploy/slurm/site-env.example.sh on the cluster login node; see deploy/slurm/README.md." >&2
  exit 2
}
for cmd in squeue sacct; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "$cmd is not on PATH; submit.sh needs both queue and accounting status." >&2
    echo "Nothing was submitted. Check the site's Slurm client/module setup." >&2
    exit 2
  }
done

for f in inlet.cfg inlet.su2; do
  [[ -f "${CASE_DIR}/${f}" ]] || { echo "MISSING ${CASE_DIR}/${f} - generate it with scripts/build-su2-case.ts" >&2; exit 2; }
done

: "${SU2_CFD:?SU2_CFD must be set in the site environment file}"
if [[ "$SU2_CFD" == */* ]]; then
  [[ -x "$SU2_CFD" ]] || { echo "SU2_CFD is not executable: $SU2_CFD" >&2; exit 2; }
else
  command -v "$SU2_CFD" >/dev/null 2>&1 || { echo "SU2_CFD is not resolvable on PATH: $SU2_CFD" >&2; exit 2; }
fi
export SU2_CFD
export CASE_DIR
CASE_DIR="$(cd "$CASE_DIR" && pwd)"

args=(--export=ALL --parsable)
[[ -n "$PARTITION" ]] && args+=(--partition "$PARTITION")

if [[ $DRY_RUN -eq 1 ]]; then
  echo "would run: sbatch ${args[*]} ${BATCH_SCRIPT}"
  echo "  SU2_CFD=$SU2_CFD"
  echo "  CASE_DIR=$CASE_DIR"
  exit 0
fi

jobid=$(sbatch "${args[@]}" "$BATCH_SCRIPT")
jobid=${jobid%%;*}   # --parsable may append ";cluster"
echo "submitted job $jobid"
echo "polling every ${POLL}s"

while :; do
  state=$(sacct -j "$jobid" --format=State --noheader --parsable2 2>/dev/null | head -1 | tr -d ' ')
  [[ -z "$state" ]] && state=$(squeue -j "$jobid" -h -o %T 2>/dev/null || true)
  case "$state" in
    COMPLETED) echo "job $jobid COMPLETED"; exit 0;;
    FAILED|CANCELLED|TIMEOUT|OUT_OF_MEMORY|NODE_FAIL)
      echo "job $jobid ended in $state" >&2; exit 3;;
    "") echo "job $jobid no longer in the queue and no accounting record; check aeroforge-inlet-${jobid}.err" >&2; exit 3;;
    *) sleep "$POLL";;
  esac
done
