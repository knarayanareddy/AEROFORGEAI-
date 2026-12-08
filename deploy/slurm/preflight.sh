#!/usr/bin/env bash
# Validate an interactive cluster shell and case without submitting a job.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
CASE_DIR="build/su2-run"
CONFIG="inlet.cfg"
MESH="inlet.su2"
ENV_FILE="${AEROFORGE_SLURM_ENV_FILE:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --case-dir) CASE_DIR="$2"; shift 2;;
    --config) CONFIG="$2"; shift 2;;
    --mesh) MESH="$2"; shift 2;;
    --env-file) ENV_FILE="$2"; shift 2;;
    -h|--help)
      echo "Usage: $0 [--env-file SITE_ENV] [--case-dir DIR] [--config FILE] [--mesh FILE]"
      echo "Checks the shell, Slurm clients, SU2 executable, and SU2 schema. Does not submit."
      exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

if [[ -n "$ENV_FILE" ]]; then
  # shellcheck source=/dev/null
  source "${SCRIPT_DIR}/load-shell.sh" "$ENV_FILE"
elif [[ "${AEROFORGE_SLURM_ENV_LOADED:-0}" != 1 ]]; then
  # shellcheck source=/dev/null
  source "${SCRIPT_DIR}/load-shell.sh"
fi

aeroforge_slurm_preflight
CASE_DIR="$(cd "$CASE_DIR" && pwd)"
[[ -f "${CASE_DIR}/${CONFIG}" ]] || { echo "MISSING ${CASE_DIR}/${CONFIG}" >&2; exit 2; }
[[ -f "${CASE_DIR}/${MESH}" ]] || { echo "MISSING ${CASE_DIR}/${MESH}" >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { echo 'MISSING python3 (required for the v8.6.0 schema check)' >&2; exit 2; }
python3 "${REPO_ROOT}/oracle/su2_schema.py" "${CASE_DIR}/${CONFIG}" "${CASE_DIR}/${MESH}"
version_line="$("${SU2_CFD}" --help 2>&1 | head -1 | tr -d '\r' || true)"
echo "SU2 banner: ${version_line}"
case "$version_line" in
  *8.6.0*) ;;
  *) echo 'WARN: SU2 version banner did not identify v8.6.0; verify the site binary/schema match.' >&2;;
esac
echo "preflight completed for ${CASE_DIR}/${CONFIG}; no job was submitted."
