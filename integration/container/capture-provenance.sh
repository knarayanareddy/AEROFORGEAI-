#!/usr/bin/env bash
# Build the CAD/mesh/solver runner image and capture its provenance
# (image digest, OS package inventory, pip SBOM) for the WP0 record.
#
# UNTESTED in this repository's development environment (no container runtime
# available). Run, review, and correct on a clean Linux host before relying
# on it; the required WP0 output is the recorded evidence, not this script.
#
# Usage:
#   integration/container/capture-provenance.sh [OUTPUT_DIR]
# Default OUTPUT_DIR: build/container-provenance
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${1:-$ROOT/build/container-provenance}"
TAG="aeroforge/cad-mesh-runner:$(date +%Y%m%d-%H%M%S)"

mkdir -p "$OUT_DIR"

echo "[capture] building $TAG"
docker build -f "$ROOT/integration/container/Dockerfile" -t "$TAG" "$ROOT"

IMAGE_DIGEST="$(docker inspect --format='{{.Id}}' "$TAG")"
REPODIGEST="$(docker inspect --format='{{.RepoDigests}}' "$TAG" 2>/dev/null || echo '[]')"
echo "[capture] image id: $IMAGE_DIGEST"

{
  echo "aeroforge-cad-mesh-runner provenance"
  echo "built_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "tag: $TAG"
  echo "image_id: $IMAGE_DIGEST"
  echo "repo_digests: $REPODIGEST"
  uname -a
} > "$OUT_DIR/image.txt"

echo "[capture] recording OS package inventory"
docker run --rm --entrypoint /bin/sh "$TAG" -c 'dpkg-query -W -f="\${Package}=\${Version}\n"' \
  > "$OUT_DIR/os-packages.txt"

echo "[capture] recording pip SBOM"
docker run --rm --entrypoint python "$TAG" -m pip freeze > "$OUT_DIR/pip-freeze.txt"

echo "[capture] running WP0 preflight probes"
docker run --rm --entrypoint /bin/sh "$TAG" -c '
  set -e
  python -c "import cadquery as cq; print(\"cadquery\", cq.__version__)"
  python -c "import gmsh; print(\"gmsh\", gmsh.__version__)"
  SU2_CFD --help | head -1
' > "$OUT_DIR/preflight.txt" 2>&1 || rc=$?

{
  echo "captured_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "docker_version: $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
  echo "tag: $TAG"
  echo "image_id: $IMAGE_DIGEST"
  echo "preflight_exit: ${rc:-0}"
} > "$OUT_DIR/summary.txt"

echo "[capture] done. Attach $OUT_DIR to the WP0 run record."
echo "Reminder: a built-but-unpushed local image id is NOT the registry digest the WP0 gate asks for."
