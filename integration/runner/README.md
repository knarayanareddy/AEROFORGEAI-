# Persistent engine runner (WP0)

This directory provisions the local runner used for the AeroForge wedge
pipeline. It is deliberately **local and re-derivable**; it is not a
substitute for the WP0 production deliverable.

## What this runner gives you (local evidence)

| Tool | Pin | Verified |
|---|---|---|
| CadQuery | 2.5.2 | `python -c 'import cadquery; print(cadquery.__version__)'` |
| Gmsh | 4.13.1 | `python -c 'import gmsh; print(gmsh.__version__)'` |
| SU2 | v8.6.0 | `--help` banner + SHA-256 of the binary |

The provisioning script (`provision.sh`) creates a dedicated venv at
`build/runner/venv` (gitignored), installs the pinned CadQuery/Gmsh from
`integration/requirements.lock`, downloads/verifies the pinned SU2 v8.6.0
binary (official release zip, SHA-256 recorded in
`SU2-8.6.0-{macos,linux}.sha256`), and writes `runner-identity.json` with
host identity, tool versions, digests, and status.

It is idempotent and fail-closed: a banner or digest mismatch aborts the
run and never downgrades the pin silently.

## What is deliberately NOT here / still operator-side (WP0 exit gate)

This runner is a **local development harness**, not the production WP0
runner. Remaining before WP0 can pass:

- **Immutable Linux OCI image digest** — the container in
  `integration/container/Dockerfile` uses a floating base tag; capture the
  built digest and OS-package inventory (`dpkg-query` / `pip freeze`) on a
  clean Linux host, push, and record it. Only then is a run reproducible.
- **OS package inventory / SBOM** — `sbom` from the Linux image; PR/CI or
  HPC operator must own this.
- **Non-root sandbox** — no network by default, read-only root, dropped
  capabilities, seccomp/AppArmor, bounded CPU/RAM/disk/time/processes,
  explicit input/output mounts. Current `exec_limited` enforces CPU/filesize/
  processes/FSIZE but is **not** a sandbox (see docs/execution-plan-from-review.md P2).
- **Managed artifact store** — run bundles must land somewhere outside Git
  (e.g., object storage) with retention policy; this runner writes to
  `build/integration-wedge/` locally.
- **Process-count and wall-clock parity with the server** — the server
  enforces wall-clock timeout + PID-group cleanup; the standalone pipeline
  uses a portable bash watchdog with single-process kill instead. Fine for
  local runs; not equivalent to the sandboxed runner.

## Usage

```bash
# Provision (idempotent) and re-verify pinned tools
integration/runner/provision.sh

# Re-check identity record
cat build/runner/runner-identity.json

# Run the wedge pipeline on this runner
PYTHON=build/runner/venv/bin/python \
SU2_BIN=build/runner/bin/SU2_CFD \
integration/run_wedge_pipeline.sh \
  --workdir build/integration-wedge \
  [--target-size-m 0.04]  # 0.02 for a refined two-grid comparison
```

Costs to know: `cadquery`/`gmsh` pins are pinned in
`integration/requirements.lock`; SU2 is the official v8.6.0 binary (macOS
build runs under Rosetta 2 on Apple Silicon — record that in any report;
native arm64/Linux builds remain Linux-runner work). The pipeline writes to
`build/integration-wedge/` (gitignored): `wedge.cfg`, `wedge.su2`,
`history.csv`, `restart.csv`, `solver-summary.json`,
`unstructured-summary.json`, `verification.json`, `topology-summary.json`
(on failure), `aeroforge-run.zip`, `aeroforge-run.zip.sha256`.

The bundle is never a physics PASS: the manifest's physics gate attaches the
extractor's record and stays `NOT_RUN` until the unstructured extractor is
calibrated against a real run (WP1, two-grid sensitivity + engineering sign-off).

## Evidence for a run

Per `docs/external-agent-integration-handoff.md`, one evidence record per run:
commit + clean/dirty state; runner identity + tool digests; physical inputs
and one-factor change; exact commands and environment; exit code and
wall time; SHA-256 of artifacts; separate mesh/topology/residual/physics
statuses; limitations and reviewer. A run with missing evidence is
`BLOCKED`, never `PASS`.
