# Source this file in a Bash login shell to load site-specific Slurm/SU2 settings.
# Usage: source deploy/slurm/load-shell.sh [/path/to/site-env.sh]
# The optional site file is user-owned and should not be committed.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  echo "source this file from Bash: source deploy/slurm/load-shell.sh [site-env.sh]" >&2
  exit 2
fi

_AEROFORGE_SLURM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
_AEROFORGE_REPO_ROOT="$(cd "${_AEROFORGE_SLURM_DIR}/../.." && pwd)"
export AEROFORGE_REPO_ROOT="${_AEROFORGE_REPO_ROOT}"

if [[ -n "${1:-${AEROFORGE_SLURM_ENV_FILE:-}}" ]]; then
  AEROFORGE_SLURM_ENV_FILE="${1:-${AEROFORGE_SLURM_ENV_FILE}}"
  if [[ ! -r "${AEROFORGE_SLURM_ENV_FILE}" ]]; then
    echo "cannot read site environment: ${AEROFORGE_SLURM_ENV_FILE}" >&2
    return 2
  fi
  # shellcheck source=/dev/null
  source "${AEROFORGE_SLURM_ENV_FILE}"
  export AEROFORGE_SLURM_ENV_FILE
fi

for _bin_dir_var in SLURM_BIN_DIR SU2_BIN_DIR; do
  _bin_dir="${!_bin_dir_var:-}"
  if [[ -n "${_bin_dir}" ]]; then
    if [[ ! -d "${_bin_dir}" ]]; then
      echo "${_bin_dir_var} is not a directory: ${_bin_dir}" >&2
      return 2
    fi
    case ":${PATH}:" in
      *":${_bin_dir}:"*) ;;
      *) PATH="${_bin_dir}:${PATH}" ;;
    esac
  fi
done
export PATH

# Set by the sourceable loader so submit.sh does not source a site file twice.
export AEROFORGE_SLURM_ENV_LOADED=1

# Lightweight preflight for interactive use; this does not submit a job.
aeroforge_slurm_preflight() {
  local missing=0 command_name
  for command_name in sbatch squeue sacct; do
    if command -v "${command_name}" >/dev/null 2>&1; then
      printf 'ok  %-8s %s\n' "${command_name}" "$(command -v "${command_name}")"
    else
      printf 'MISSING %s (no Slurm client/controller access in this shell)\n' "${command_name}" >&2
      missing=1
    fi
  done
  if [[ -n "${SU2_CFD:-}" ]] && { [[ -x "${SU2_CFD}" ]] || command -v "${SU2_CFD}" >/dev/null 2>&1; }; then
    printf 'ok  %-8s %s\n' SU2_CFD "${SU2_CFD}"
  else
    echo 'MISSING SU2_CFD (set it to the SU2 executable in the site environment file)' >&2
    missing=1
  fi
  if [[ ${missing} -ne 0 ]]; then
    echo 'Shell loaded, but Slurm submission is not ready; no job was submitted.' >&2
    return 2
  fi
  echo 'Slurm/SU2 shell preflight passed; no job was submitted.'
}

unset _AEROFORGE_SLURM_DIR _AEROFORGE_REPO_ROOT _bin_dir_var _bin_dir
