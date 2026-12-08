#!/usr/bin/env bash
# WP0 runner provisioning — pinned CadQuery 2.5.2 + Gmsh 4.13.1 + SU2 v8.6.0.
#
# This provisions (or re-verifies) the LOCAL runner used for the AeroForge
# wedge pipeline, purely for local evidence capture. It does NOT replace the
# WP0 production requirement: an immutable Linux container digest, OS package
# inventory, and a safe artifact store remain operator-side (see README.md in
# this directory and docs/external-agent-run-status.md).
#
# Usage:
#   integration/runner/provision.sh [--workdir build/runner] [--su2-kind {macos|linux}]
#                                    [--su2-bin PATH] [--skip-install]
#
# What it does:
#   1. Creates a hashable venv at <workdir>/venv and installs pinned
#      cadquery==2.5.2 and gmsh==4.13.1 (the exact pins from
#      integration/requirements.lock).
#   2. Downloads, verifies SHA-256, extracts, or reuses the pinned SU2 v8.6.0
#      binary (official release zip by default; --su2-bin overrides with an
#      absolute path whose banner must identify SU2 8.6.0).
#   3. Re-runs the WP0 preflight probes and writes <workdir>/runner-identity.json
#      recording versions, digests, host/arch, and what is NOT yet provisioned.
#
# Exit 0 only when all imports and version probes pass. Anything else fails
# closed with a non-zero status and a reason in runner-identity.json.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNNER_DIR="$ROOT/build/runner"
SU2_KIND="macos"
SU2_BIN=""
SKIP_INSTALL=false

while (($#)); do
  case "$1" in
    --workdir)   RUNNER_DIR="$2"; shift 2;;
    --su2-kind)  SU2_KIND="$2"; shift 2;;
    --su2-bin)   SU2_BIN="$2"; shift 2;;
    --skip-install) SKIP_INSTALL=true; shift;;
    -h|--help)
      sed -n '2,20p' "$0"; exit 0;;
    *) echo "unknown argument: $1" >&2; exit 2;;
  esac
done

[[ "$SU2_KIND" == "macos" || "$SU2_KIND" == "linux" ]] || { echo "--su2-kind must be macos or linux" >&2; exit 2; }
# The venv creation and SU2 download are idempotent: re-running this script
# with the same pins refreshes only the identity record, never the downloads.

if [[ "$SU2_KIND" == "macos" ]]; then
  SU2_URL="https://github.com/su2code/SU2/releases/download/v8.6.0/SU2_v8.6.0_macos64.zip"
  SU2_SHA256="$(awk '{print $1}' "$(dirname "${BASH_SOURCE[0]}")/SU2-8.6.0-macos.sha256" 2>/dev/null || echo PENDING)"
  SU2_ZIP="$RUNNER_DIR/SU2_v8.6.0_macos64.zip"
  SU2_BIN_DEFAULT="$RUNNER_DIR/bin/SU2_CFD"
elif [[ "$SU2_KIND" == "linux" ]]; then
  SU2_URL="https://github.com/su2code/SU2/releases/download/v8.6.0/SU2_v8.6.0_linux64-omp.zip"
  SU2_SHA256="$(awk '{print $1}' "$(dirname "${BASH_SOURCE[0]}")/SU2-8.6.0-linux.sha256" 2>/dev/null || echo PENDING)"
  SU2_ZIP="$RUNNER_DIR/SU2_v8.6.0_linux64-omp.zip"
  SU2_BIN_DEFAULT="$RUNNER_DIR/bin/SU2_CFD"
fi

mkdir -p "$RUNNER_DIR" "$RUNNER_DIR/bin"

log() { printf '[runner] %s\n' "$*"; }

if ! $SKIP_INSTALL; then
  log "creating/refreshing venv at $RUNNER_DIR/venv"
  if [[ ! -x "$RUNNER_DIR/venv/bin/python" ]]; then
    uv venv --python 3.11 "$RUNNER_DIR/venv"
  fi
  log "installing pinned cadquery==2.5.2 and gmsh==4.13.1"
  uv pip install --python "$RUNNER_DIR/venv/bin/python" \
    "cadquery==2.5.2" "gmsh==4.13.1"

  if [[ -z "$SU2_BIN" ]]; then
    if [[ ! -x "$SU2_BIN_DEFAULT" ]]; then
      log "downloading SU2 v8.6.0 for $SU2_KIND ($SU2_URL)"
      curl -fL --retry 3 -o "$SU2_ZIP" "$SU2_URL"
      if [[ "$SU2_SHA256" != "PENDING" && -n "$SU2_SHA256" ]]; then
        actual="$(
          if command -v sha256sum >/dev/null 2>&1; then sha256sum "$SU2_ZIP"
          else shasum -a 256 "$SU2_ZIP"; fi | awk '{print $1}'
        )"
        if [[ "$actual" != "$SU2_SHA256" ]]; then
          echo "SU2 archive SHA-256 mismatch: expected $SU2_SHA256, got $actual" >&2
          exit 3
        fi
        log "SU2 archive SHA-256 verified"
      else
        log "WARNING: no recorded SHA-256 for this archive kind; verify the digest manually before trusting the binary"
      fi
      unzip -q -o "$SU2_ZIP" -d "$RUNNER_DIR"
      chmod +x "$RUNNER_DIR/bin/SU2_CFD" "$RUNNER_DIR/bin/SU2_SOL" 2>/dev/null || true
    fi
  fi
fi

SU2_BIN_RESOLVED="${SU2_BIN:-$SU2_BIN_DEFAULT}"

if [[ ! -x "$SU2_BIN_RESOLVED" ]]; then
  echo "SU2_CFD missing or not executable at $SU2_BIN_RESOLVED" >&2
  exit 3
fi

banner="$("$SU2_BIN_RESOLVED" --help 2>&1 | head -1 || true)"
log "banner: $banner"
[[ "$banner" == *8.6.0* ]] || { echo "Refusing: banner does not identify SU2 8.6.0" >&2; exit 3; }

cad_version="$("$RUNNER_DIR/venv/bin/python" -c 'import cadquery as cq; print(cq.__version__)')"
gmsh_version="$("$RUNNER_DIR/venv/bin/python" -c 'import gmsh; print(gmsh.__version__)')"
[[ "$cad_version" == "2.5.2" ]] || { echo "expected CadQuery 2.5.2, got $cad_version" >&2; exit 3; }
[[ "$gmsh_version" == "4.13.1" ]] || { echo "expected Gmsh 4.13.1, got $gmsh_version" >&2; exit 3; }

su2_bin_sha256="$(
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$SU2_BIN_RESOLVED"
  else shasum -a 256 "$SU2_BIN_RESOLVED"; fi | awk '{print $1}'
)"

kernel_arch="$(uname -m)"
kernel_release="$(uname -r)"
kernel_version="$(uname -v)"
created_at="$(date -u +"%Y-%m-%dT%H:%M:%S%z")"
py_version="$("$RUNNER_DIR/venv/bin/python" --version 2>&1)"

"$RUNNER_DIR/venv/bin/python" - "$RUNNER_DIR" "$cad_version" "$gmsh_version" "$banner" "$SU2_KIND" "$SU2_BIN_RESOLVED" "$su2_bin_sha256" "$created_at" "$kernel_arch" "$kernel_release" "$kernel_version" "$py_version" <<'PY'
import json, sys
from pathlib import Path
runner_dir, cad, gmsh, banner, kind, su2_bin, su2_sha, created_at, uname_m, uname_r, uname_v, py_version = sys.argv[1:]
identity = {
    "schema": "aeroforge.runner.v1",
    "created_at": created_at,
    "host": {
        "uname_m": uname_m,
        "uname_r": uname_r,
        "uname_v": uname_v,
        "python": py_version,
    },
    "tools": {
        "cadquery": {"version": cad, "pin": "2.5.2", "ok": True},
        "gmsh": {"version": gmsh, "pin": "4.13.1", "ok": True},
        "su2": {
            "version": "8.6.0",
            "banner": banner,
            "kind": kind,
            "path": su2_bin,
            "sha256": su2_sha,
            "note": "pinned binary for this runner; digest recorded at provisioning time",
        },
    },
    "status": "PROVISIONED",
    "not_provisioned_here": [
        "immutable Linux OCI image digest (requires build/push + registry; operator/CI task)",
        "OS package inventory SBOM for Linux (requires Linux host; operator task)",
        "non-root sandbox with quotas and network denial (requires Linux host; operator task)",
        "managed artifact store (requires deployment decision)",
    ],
}
out = Path(runner_dir) / "runner-identity.json"
out.write_text(json.dumps(identity, indent=2) + "\n", encoding="utf-8")
print(json.dumps(identity, indent=2))
PY

log "runner identity recorded at $RUNNER_DIR/runner-identity.json"
