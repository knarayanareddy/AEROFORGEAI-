#!/usr/bin/env bash
# Build/publish the runner image and capture immutable provenance.
#
# This script deliberately refuses a mutable tag. The operator must provide the
# registry digest after pushing the image; a local image ID is not a release
# identity.
#
# Required:
#   IMAGE_REF=registry.example/aeroforge/cad-mesh-runner@sha256:...
#   PYTHON_BASE_DIGEST=sha256:...
#
# Optional:
#   OUT_DIR=build/container-provenance
#   BUILD_TAG=registry.example/aeroforge/cad-mesh-runner:8.6.0
#   DOCKER_CONTEXT=.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="${OUT_DIR:-$ROOT/build/container-provenance}"
IMAGE_REF="${IMAGE_REF:-}"
BASE_DIGEST="${PYTHON_BASE_DIGEST:-}"
BUILD_TAG="${BUILD_TAG:-}"
DOCKER_CONTEXT="${DOCKER_CONTEXT:-$ROOT}"

fail() { echo "capture-provenance: $*" >&2; exit 2; }
command -v docker >/dev/null 2>&1 || fail "docker is required on the operator host"
[[ "$IMAGE_REF" =~ @sha256:[0-9a-f]{64}$ ]] || fail "IMAGE_REF must be an immutable repository@sha256:<64 lowercase hex> reference"
[[ "$BASE_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "PYTHON_BASE_DIGEST must be sha256:<64 lowercase hex characters>"

mkdir -p "$OUT_DIR"

if [[ -n "$BUILD_TAG" ]]; then
  echo "[capture] building $BUILD_TAG with approved base digest"
  docker build \
    --build-arg "PYTHON_BASE_DIGEST=$BASE_DIGEST" \
    -f "$ROOT/integration/container/Dockerfile" \
    -t "$BUILD_TAG" "$DOCKER_CONTEXT"
  echo "[capture] push the image and set IMAGE_REF to its registry digest before continuing"
fi

echo "[capture] inspecting immutable image $IMAGE_REF"
docker image inspect "$IMAGE_REF" > "$OUT_DIR/image-inspect.json"

docker run --rm --network none --read-only --cap-drop ALL \
  --tmpfs /tmp:rw,noexec,nosuid,size=256m \
  --entrypoint /bin/sh "$IMAGE_REF" -c 'id; python -c "import cadquery as cq; print(\"cadquery\", cq.__version__)"; python -c "import gmsh; print(\"gmsh\", gmsh.__version__)"; SU2_CFD --help | head -1' \
  > "$OUT_DIR/preflight.txt" 2>&1

docker run --rm --network none --read-only --cap-drop ALL \
  --entrypoint /bin/sh "$IMAGE_REF" -c 'dpkg-query -W -f="${Package}=${Version}\n"' \
  > "$OUT_DIR/os-packages.txt"

docker run --rm --network none --read-only --cap-drop ALL \
  --entrypoint python "$IMAGE_REF" -m pip freeze \
  > "$OUT_DIR/pip-freeze.txt"

command -v syft >/dev/null 2>&1 || fail "syft is required to retain the SBOM"
syft "$IMAGE_REF" -o cyclonedx-json="$OUT_DIR/sbom.cdx.json"
[[ -s "$OUT_DIR/sbom.cdx.json" ]] || fail "syft produced no SBOM"

command -v trivy >/dev/null 2>&1 || fail "trivy is required to retain the vulnerability scan"
trivy image --scanners vuln,secret --format json --output "$OUT_DIR/trivy.json" "$IMAGE_REF"
[[ -s "$OUT_DIR/trivy.json" ]] || fail "trivy produced no vulnerability scan"

python3 - "$OUT_DIR" "$IMAGE_REF" "$BASE_DIGEST" <<'PY'
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

out = Path(sys.argv[1])
image_ref = sys.argv[2]
base_digest = sys.argv[3]
files = {}
for path in sorted(out.iterdir()):
    if path.is_file() and path.name not in {"provenance.json", "image-inspect.json"}:
        files[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()

payload = {
    "schema": "aeroforge.container-provenance.v1",
    "captured_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    "image_ref": image_ref,
    "base_image_digest": base_digest,
    "files": files,
    "operator": os.getenv("USER", "unknown"),
}
(out / "provenance.json").write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n")
print(json.dumps(payload, indent=2, sort_keys=True))
PY

echo "[capture] complete: $OUT_DIR"
