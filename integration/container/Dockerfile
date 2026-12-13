# CAD/mesh/solver adapter image for the AeroForge external WP0/WP1 gates.
#
# The base-image digest is intentionally a required build argument. A mutable
# tag is not acceptable for a production runner, and this sandbox cannot query
# the operator's registry mirror to resolve the digest safely. The last-mile
# operator must supply the digest from the approved registry and record it in
# the image lock/provenance record.
#
# Example (replace with the registry-approved digest, never a guessed value):
#   docker build --build-arg PYTHON_BASE_DIGEST=sha256:<approved-digest> ...
ARG PYTHON_BASE_DIGEST
FROM python:3.11.11-slim-bookworm@${PYTHON_BASE_DIGEST}

# This image is a sealed worker, not a physics gate: mesh/topology gates run
# inside it, residual and physics verdicts stay NOT_RUN until calibrated
# against real SU2 output. Container runtime isolation is enforced by the
# deployment manifest/operator, not by this Dockerfile alone.

ARG SU2_VERSION=8.6.0
ARG SU2_URL=https://github.com/su2code/SU2/releases/download/v8.6.0/SU2_v8.6.0_linux64-omp.zip
ARG SU2_SHA256=b306dcb7e76caec54e376542916aae14a32abd6c2f6fa8b871ec10ffe80b41ac

LABEL org.opencontainers.image.title="aeroforge-cad-mesh-runner" \
      org.opencontainers.image.source="https://github.com/knarayanareddy/AEROFORGEAI-" \
      org.opencontainers.image.description="Pinned CadQuery 2.5.2 + Gmsh 4.13.1 + SU2 v8.6.0 (OpenMP) runner for the AeroForge CAD/CFD gates. Base digest is supplied by the release image lock." \
      org.opencontainers.image.version="1"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONNOUSERSITE=1 \
    PYTHONPATH=/opt/aeroforge \
    AEROFORGE_SU2_HOME=/opt/su2 \
    HOME=/tmp/aeroforge-home \
    PATH=/opt/su2/bin:$PATH

# libgomp1 is required by the OpenMP build of SU2 (linux64-omp). libgl1/libglu1
# are required by the Gmsh/OCC wheels.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglu1-mesa libxrender1 libxext6 libsm6 libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 aeroforge \
 && useradd --uid 10001 --gid 10001 --create-home --shell /usr/sbin/nologin aeroforge

# Exact CAD/mesh engines and Python dependencies (hashes inside the lock).
COPY integration/requirements.lock /tmp/requirements.lock
RUN python -m pip install --no-cache-dir --disable-pip-version-check -r /tmp/requirements.lock \
 && rm /tmp/requirements.lock

# Pinned SU2 v8.6.0 OpenMP binary. Download and verify SHA-256 before trusting
# the archive; a mismatch fails the build. Override SU2_URL/SU2_SHA256 only via
# a reviewed ARG change, never by editing the digest to fit a downloaded file.
RUN python - "$SU2_URL" "$SU2_SHA256" /opt/su2 <<'PY'
import hashlib
import io
import sys
import urllib.request
import zipfile

url, expected, dest = sys.argv[1], sys.argv[2], sys.argv[3]
with urllib.request.urlopen(url, timeout=300) as response:
    data = response.read()
actual = hashlib.sha256(data).hexdigest()
if actual != expected:
    sys.exit(f"SU2 archive SHA-256 mismatch: expected {expected}, got {actual}. Refusing to install.")
zipfile.ZipFile(io.BytesIO(data)).extractall(dest)
print(f"SU2 archive verified: {actual}")
PY
RUN chmod +x /opt/su2/bin/SU2_* /opt/su2/bin/FADO/*.py 2>/dev/null || true

COPY integration/aeroforge_integration /opt/aeroforge/aeroforge_integration
RUN mkdir -p /work /tmp/aeroforge-home \
 && chown -R 10001:10001 /work /tmp/aeroforge-home
USER 10001:10001
WORKDIR /work
ENTRYPOINT ["python"]
CMD ["-c", "import cadquery, gmsh; print('cadquery', cadquery.__version__, '| gmsh', gmsh.__version__)"]
