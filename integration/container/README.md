# Immutable runner image

The runner Dockerfile is intentionally fail-closed for production builds:
`PYTHON_BASE_DIGEST` is a required build argument. Do not replace it with a
mutable tag or guess a digest.

## Operator procedure

1. Resolve `python:3.11.11-slim-bookworm` through the approved registry mirror.
2. Build with the approved base digest:

   ```sh
   docker build \
     --build-arg PYTHON_BASE_DIGEST=sha256:<approved-base-digest> \
     -f integration/container/Dockerfile \
     -t registry.example/aeroforge/cad-mesh-runner:8.6.0
   ```

3. Push the image and resolve the immutable registry digest. A local image ID or
   timestamp tag is not sufficient.
4. Run `integration/container/capture-provenance.sh` with `IMAGE_REF` set to the
   pushed `repository@sha256:...` reference. Capture:
   - image and base identity;
   - `pip freeze` and OS package inventory;
   - an SPDX or CycloneDX SBOM;
   - vulnerability scan output;
   - CadQuery/Gmsh/SU2 preflight output;
   - the worker image digest and deployment configuration.
5. Obtain and independently verify a signed image provenance/attestation (for
   example with the organization-approved cosign/SLSA policy). The local
   `provenance.json` is a hash inventory, not a signature.
6. Copy the resolved values and retained attestation path into a reviewed
   deployment image lock based on `image-lock.example.json`. Never commit
   credentials or private registry tokens.
7. Run the worker rootless, with a read-only root filesystem, no network, dropped
   capabilities, a seccomp/AppArmor profile, explicit mounts, and bounded CPU,
   memory, process, disk, and wall time. Those are runtime controls and cannot
   be established by this Dockerfile alone.

The sandbox does not provide a container runtime or a registry, so the example
lock remains unresolved here. `scripts/check-container-lock.py` rejects it in a
release gate and reports exactly which operator fields are still missing.
