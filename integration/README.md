# External wedge integration (local harness)

This adds an executable **CadQuery → Gmsh → SU2** path for the simple 2-D verification wedge, plus mesh gates, residual summaries, hash manifests, a ZIP handoff, and an opt-in local FastAPI job API. It is new integration code; it is **not evidence that these tools have run successfully in this checkout**.

## Status / evidence boundaries

- CadQuery is required at **2.5.2** and Gmsh at **4.13.1**. The code rejects other versions. `requirements.lock` pins the resolved Python dependency set; the container Dockerfile pins direct Python dependencies and uses a fixed Python base tag. **The OS image and built OCI digest are not yet immutably pinned**—capture the final image digest and package inventory before calling a run reproducible.
- The generated STEP face carries a `faces.json` sidecar with expected inlet/outlet/farfield/wall tags. Gmsh re-imports the STEP and assigns physical groups from boundary extents, not from the JSON claim.
- The MSH 2.2 ASCII converter accepts only first-order 2-D triangles and line boundary groups. It checks marker presence, finite planar coordinates, connectivity, non-degenerate cells, a 5° minimum-angle floor, and minimum area. That is only a **basic mesh screen**, not boundary-layer adequacy or mesh independence.
- The SU2 runner rejects a binary that does not identify as v8.6.0 and uses the repository's wedge configuration with the generated unstructured mesh. Post-processing reads the actual history and restart CSV: it summarizes residual trend and derives nodal density, pressure, speed, and Mach from conservative fields. These diagnostics are separate from physics validation. A fail-closed unstructured extractor (`aeroforge_integration/unstructured.py`) maps restart fields by PointID and actual coordinates, interpolates across real triangles, and detects a single shock jump. It is **not calibrated against a real unstructured SU2 wedge result**, so it emits diagnostics with `physics_verification: NOT_RUN` even if SU2 exits 0 or meets a residual threshold. The pipeline now invokes it (`aeroforge_integration/pipeline_diagnostics.py`) after SU2: restart↔mesh topology is a hard gate (coordinate match; on mismatch the pipeline writes `topology-summary.json` and exits 3 with no bundle), and the extractor's `NOT_RUN` record is attached to the bundle via `verification.json`.
- The archive manifest records the exact files' SHA-256, tool identity, case inputs, mesh/residual gates, and explicit verification status. Mutations between manifest generation and ZIP writing fail closed.
- Local checks can exercise MSH conversion, provenance packaging, residual summaries, and API authentication/validation without CAD/Gmsh/SU2. Run the integration contract suite with `python -m unittest discover -s integration/tests -v`.

## Run the actual external pipeline

This requires Linux shared libraries for OpenCascade/Gmsh (including GL libraries), the locked Python dependencies, and an **identified SU2_CFD 8.6.0 executable**. Do not substitute a solver or version silently.

```bash
python3 -m venv .venv
.venv/bin/pip install -r integration/requirements.lock
.venv/bin/pip install -e integration --no-deps
SU2_BIN=/absolute/path/to/SU2_CFD \
  integration/run_wedge_pipeline.sh --workdir build/integration-wedge
```

The pipeline keeps raw inputs and logs in its work directory and emits `aeroforge-run.zip`. `solver.json` records the solver's actual exit code (written even when the solver fails, before the fail-closed exit). It stops if CadQuery, Gmsh, SU2, expected outputs, the density-residual history gate, or the restart/mesh topology gate is malformed. **It intentionally does not issue an inlet/wedge physics PASS for an unstructured mesh.** A successful process exit is not validation. The runner expects the executable's `--help` first line to identify SU2 8.6.0.

Build the CAD/Gmsh adapter image from the repository root using `integration/container/Dockerfile`. For every run record the exact OCI image digest, `pip freeze`, `dpkg-query -W`, SU2 banner/build identity, and command. Do not use floating `latest` tags. The container is not an SU2 image and not a full isolation boundary by itself.

## Local API/job service

The service is a single-user development harness, defaulting to loopback, with an explicit 32+ character bearer secret, strict Pydantic input schema, SQLite job/event history, one active run, SSE events, cancellation, bounded wall time/resource limits, safe fixed command invocation, and allowlisted artifact downloads. A versioned typed job contract now connects an opt-in browser SSE transport to this harness through a same-origin Vite dev proxy that injects the token server-side; browser code never holds a token, hostname, command, path, or environment. Jobs and artifacts stay `SCAFFOLD`/`NOT_RUN` until a verified engine run exists. There is no identity provider, per-user authorization, remote TLS, or production storage/retention/key management.

```bash
.venv/bin/pip install -e 'integration[test]'
export AEROFORGE_API_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(36))')"
export AEROFORGE_ENABLE_RUNNER=true
export SU2_BIN=/absolute/path/to/SU2_CFD
# Pin the pipeline's CAD/Gmsh interpreter explicitly (the server's own
# interpreter cannot import cadquery/gmsh). Absolute path, not request input.
export AEROFORGE_PYTHON=/absolute/path/to/runner/venv/bin/python
# Keep the server on 127.0.0.1; do not bind this harness publicly.
.venv/bin/aeroforge-api
```

`python -m aeroforge_integration.server` is equivalent to `aeroforge-api`.

`exec_limited` applies conservative POSIX limits around the pipeline, but it is
not a sandbox: a platform that refuses a limit (macOS rejects `RLIMIT_AS`;
`RLIMIT_NPROC` counts per-UID processes, so it is applied on Linux only) is
warned about in the job log instead of being silently tolerated — check the
`warning: could not set ...` lines in `api-runner-raw.log` before trusting a
run's limits. Tools that write state into the run directory (ezdxf, FLTK)
are excluded from the sealed bundle.

`POST /v1/jobs` accepts only wedge parameters, not a command/path or uploaded code, and requires an `Idempotency-Key` equal to the SHA-256 of the exact request body; a replay returns the original receipt with status 200 and `Idempotency-Replayed: true`. It returns `202` with a job id; use `GET /v1/jobs/{id}`, `GET /v1/jobs/{id}/events` (resumable by query parameter or `Last-Event-ID`), `POST /v1/jobs/{id}/cancel`, and allowlisted artifact download. The runner remains disabled by default. Remote bind requires an explicit risk acknowledgement, but **that flag does not make remote use secure or production-ready**. Do not use protected/customer/export-controlled data.

## Tests

```bash
.venv/bin/python -m unittest discover -s integration/tests -v
```

The tests use hand-written MSH input and local API contract tests. They are not a substitute for executing the actual CAD/Gmsh/SU2 chain. In the 2026-12-08 sandbox check, CadQuery import failed because `libGL.so.1` was missing and Gmsh import failed because `libGLU.so.1` was missing. An SU2 v8.6.0 binary was available only at an ephemeral `/tmp` path and was not part of a pinned runner. The structured wedge and first-order inlet were run separately, but the CAD/Gmsh/unstructured-SU2 chain remains unexecuted.
