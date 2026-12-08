# Phase 5 — Integration: making SU2 and Slurm real

**Status (2026-12-08): the real SU2 v8.6.0 wedge benchmark passed convergence,
restart-topology, shock-angle and pressure-ratio checks. The default Phase 2 inlet
has a first-order residual/topology pass, and a 180×90 first-order refinement
reached the residual target after ASCII-restart continuation. Both inlet grids
miss the 2% shock targets; higher-order runs under the intended far-field
boundary still miss the residual gate. An all-supersonic-top sensitivity run
reached the residual target but had backflow and is not physically acceptable.
No Slurm job has been submitted. A separate isolator SST RANS scaffold has only
passed a two-time-step local smoke run; it has no validated shock-train result.**

See [`phase-5-real-wedge-run.md`](./phase-5-real-wedge-run.md) for the wedge and
[`phase-5-inlet-run.md`](./phase-5-inlet-run.md) for the inlet run evidence and
remaining numerical work. The historic scaffold notes below are not status
claims about either run.

This document exists because two roadmap rows are unbacked:

| Gap | Why it is open |
|---|---|
| No Phase 2 inlet physics validation | First-order output misses the 2% ramp-shock targets; second-order runs have not converged |
| Slurm has no cluster | There is no controller to submit to |

The wedge execution is reproducible through `scripts/su2-wedge-run.sh`; the
first-order Phase 2 inlet execution is reproducible through `scripts/su2-run.sh`.
The inlet's actual restart topology is verified, but its ramp-shock accuracy is
not. Cluster execution remains open.

---

## 1. What is already in place

| File | Status | What it does |
|---|---|---|
| `src/lib/su2Results.ts` | **written, tested** | Parses `history.csv` and `restart.csv`; every format rule cites a v8.6.0 source line |
| `scripts/harness.test.sh` | **11 checks, verified to fail pre-fix** | Regression suite for the four review defects (§1a) |
| `src/lib/su2Results.test.ts` | **30 pass, 4 skip by default; 34 pass with wedge + coarse, uniform-j and refined inlet run dirs** | Synthetic regressions plus opt-in parsing of actual solver runs and ramp extraction |
| `fixtures/su2/*.synthetic.csv` | **synthetic** | Hand-written to the documented format, loudly labelled |
| `scripts/su2-run.sh` | **first-order run + topology passed; physics ungraded** | Runs the inlet, requires residual target and verifies restart topology |
| `scripts/build-su2-wedge.py` | **real case generated** | Writes a row-major structured M=5.5, 10° Euler wedge case |
| `scripts/su2-wedge-run.sh` | **real run passed** | Generates, runs and grades the structured wedge case |
| `scripts/check-su2-results.ts` | **real wedge output passed** | Parses actual history/restart, verifies mesh topology/order, extracts shock metrics and gates at 2% |
| `deploy/slurm/su2-inlet.sbatch` | **written, never submitted** | One-node batch job |
| `deploy/slurm/submit.sh` | **written, never submitted** | Validates inputs, submits, polls to a terminal state |

The wedge physics gate and the inlet's first-order convergence/topology checks
have both been exercised against actual SU2 output. Inlet shock accuracy and
Slurm execution remain unverified.

---

## 1a. Defects found in review of the scaffold

The scaffold was reviewed and four defects were reported. **All four were real**,
and all four were the same class of bug: the script exited 0, or lost the
evidence, while appearing to work. They are recorded here rather than quietly
fixed, because this project's whole argument rests on not accepting green output
at face value.

| # | Defect | Consequence if shipped |
|---|---|---|
| 1 | `su2-run.sh` invoked the builder as `../scripts/build-su2-case.ts` | Under the documented default workdir `build/su2-run` this resolves under `build/`, so the harness aborted before running SU2 |
| 2 | `check-su2-results.ts` skipped the pressure check when `written > 0` was false | A diverged run (p ≤ 0) passed the consistency check and exited 0; Mach was NaN or Infinity |
| 3 | `su2Results.ts` used `Number('')`, which is `0` | A blank `Pressure` cell parsed as a valid zero, was then skipped by defect 2, and the run exit 0 "internally consistent" |
| 4 | `su2-inlet.sbatch` captured `PIPESTATUS` after a pipeline under `set -e` | A failing solver killed the script before the copy-back, losing `history.csv` and `su2.log` on sites that purge scratch |

Defects 2 and 3 **compound**: the blank cell became a zero, the zero skipped the
check, and the script reported success. Reproduced end-to-end before fixing:

```
Consistency
  pressure from (rho, rhoU, rhoV, E) vs written Pressure: worst relative 0.00e+0
RESULT: run parsed and internally consistent. Shock angle not yet extracted.
EXIT CODE = 0
```

That is a malformed restart reporting `0.00e+0` error and exiting 0. It is
precisely the false tick this project has been trying to avoid since Phase 0, and
it was in code written for the very feature meant to prevent false ticks.

### What stops them recurring

`scripts/harness.test.sh` — 11 checks, one per defect plus the guards that must
keep working. **Verified to fail against the pre-fix code**: 8 of 11 fail, 3 pass.
A test that passes both before and after a fix proves nothing, so this was
checked rather than assumed.

```
before the fix:  3 passed, 8 failed
after the fix:  11 passed, 0 failed
```

Running it in CI means the behaviour cannot silently regress.

### The fourth finding, partial

The reviewer also noted the `--version` probe in `su2-inlet.sbatch`
(`"${SU2_CFD}" --version 2>/dev/null | head -1 || true`). That line is
mitigated by `|| true` but is still untidy: it masks a missing binary that step 3
of the script would catch anyway. It is left in place because it is diagnostic
output, not a control, and the substantive checks that follow it are unaffected.

---

## 2. Getting an SU2 v8.6.0 binary

The release tarballs are on `objects.githubusercontent.com`, which is blocked from
this environment (the same block that stopped the OPA CLI in Phase 4). The source
tarball from `codeload.github.com` works, which is why `oracle/su2_schema.json`
could be built. Building SU2 from source is a 20–40 minute compile and needs
MPI and a C++ toolchain.

Three routes, in order of preference:

### Route A — container (recommended)

SU2 publishes prebuilt images. This is the only route that gives a reproducible
version without a local toolchain:

```bash
docker pull su2code/su2:8.6.0      # verify the tag exists first
docker run --rm -v "$PWD/build/su2-run:/work" -w /work \
  su2code/su2:8.6.0 SU2_CFD --help
```

**Verify this before relying on it.** The tag name and the binary path inside the
image are not confirmed here. If the image has `SU2_CFD` at a different path,
`scripts/su2-run.sh --su2-bin` takes an explicit path.

### Route B — conda

`conda install -c conda-forge su2` may have a matching build. Check the version:

```bash
SU2_CFD --version    # must report 8.6.0
```

A different version is not automatically a problem, but `oracle/su2_schema.json`
was extracted from the `v8.6.0` tag, and CI asserts the two match. A different
version means that job is comparing against the wrong registry and the config
validation stops meaning anything.

### Route C — build from source

```bash
curl -sSL -o su2-src.tar.gz \
  https://codeload.github.com/su2code/SU2/tar.gz/refs/tags/v8.6.0
tar xzf su2-src.tar.gz && cd SU2-8.6.0
./meson.py build --optimization=2 -Dwith-mpi=enabled
./ninja.py -C build install
```

This is what CI would do if the compile time were acceptable; it is not, which is
why the CI job validates the *schema* against the source rather than building.

---

## 3. The real wedge run

The wedge benchmark has been generated, run in the external SU2 v8.6.0 solver,
and graded from the actual `history.csv` and `restart.csv`. The reproducible
entry point is:

```bash
./scripts/su2-wedge-run.sh --su2-bin /path/to/SU2_CFD
```

It creates an M=5.5, θ=10° case with `scripts/build-su2-wedge.py`, runs
`SU2_CFD`, requires non-empty solver artifacts, and invokes the checker. Detailed
build provenance and measurements are recorded in
[`phase-5-real-wedge-run.md`](./phase-5-real-wedge-run.md). The exact run reached
inner iteration 469 with `rms[Rho] = -8.009653` (log10), and SU2 exited
successfully.

The Phase 2 inlet has since run with explicit supersonic inlet/outlet markers
and segmented boundary faces. A first-order run reached the configured residual
target and its restart matched the 120×60 mesh. This is a topology/convergence
result only: an exploratory first-ramp extraction misses the 2% criteria, and
higher-order attempts have not converged. See [`phase-5-inlet-run.md`](./phase-5-inlet-run.md).

---

## 4. Restart topology and shock extraction

The checker no longer assumes that a flat restart can be reshaped safely. For a
real run it:

1. Parses the sequential `PointID` values and the source SU2 mesh.
2. Infers `nx × ny` from the first four-node quad and checks the point count.
3. Verifies every volume element against the row-major structured connectivity.
4. Compares each restart x/y coordinate to the mesh coordinate at that same
   point index before using the grid layout.
5. In wedge mode, recovers pressure from conservative variables, locates the
   shock and compares median β and p₂/p₁ to exact θ–β–M theory. The inlet harness
   uses `--topology-only` because inlet-specific shock extraction is not yet
   accepted.

The actual run matched all 20,301 coordinates (maximum absolute difference
`5.551115123125783e-17 m`) and all 20,000 quad connectivity rows. The measured
shock was β = 18.5956° vs 18.3869° exact (+1.135%) and p₂/p₁ = 3.3460 vs 3.3448
(+0.037%), both within the 2% acceptance threshold. The script exits nonzero if
convergence, topology or either physics criterion fails.

Synthetic parser fixtures remain explicitly labelled and are not used as
substitutes for solver output. An opt-in test parses a real run when
`SU2_REAL_WORKDIR` points at its artifacts; the repository does not check in the
multi-megabyte solver restart or binary.

---

## 5. CI and remaining external work

CI continues to test the parser, topology/extraction helpers, and exact physics
without compiling SU2 on every push. To re-run the actual integration test when
real outputs are available:

```bash
SU2_REAL_WORKDIR=/path/to/run npx vitest run src/lib/su2Results.test.ts
```

The remaining inlet work is specifically higher-order convergence and
calibration of the two-ramp extraction across mesh refinement before using it as
an acceptance gate. The current first-order diagnostic is outside the 2% targets;
the extractor uses geometric bounds and continuity but its plateau probes are
not yet validated. The Slurm scripts are also unsubmitted because there is no
cluster configured here. Do not copy the wedge verdict onto either item.

---

## 6. Slurm

`deploy/slurm/` is written and untested. The honest first step is smaller than
it looks:

```bash
# On the cluster, from a login node that has sbatch:
export SU2_CFD=/path/to/SU2_CFD
export CASE_DIR=/path/to/build/su2-run     # inlet.cfg and inlet.su2 must exist
./deploy/slurm/submit.sh --dry-run          # prints the exact sbatch command
./deploy/slurm/submit.sh --partition <name>
```

### Site-specific things to expect to change

| Directive | Why it will probably need editing |
|---|---|
| `--cpus-per-task=4` | SU2 runs single-threaded unless built with OpenMP; 4 is for the OS, not the solver |
| `--time=00:30:00` | Not measured. Adjust after the first run reports its wall time |
| `--mem=4G` | 7,381 points is tiny; 4G is generous. A real mesh needs more |
| `--partition` | Site-specific; passed as an argument rather than hardcoded |
| `SU2_CFD` on `PATH` | If the cluster uses modules, add `module load su2` to the sbatch file |

### The MPI question

The sbatch script runs one task. SU2 built with MPI can be launched as
`mpiexec -n N SU2_CFD inlet.cfg`, and `scripts/su2-run.sh` supports
`--nprocs N` for that. But with 7,381 points, parallel decomposition gains
almost nothing and makes the failure modes worse. **Start with one rank.** Raise
it only when the mesh grows.

---

## 7. Checklist

The wedge benchmark items below are complete and documented. The inlet BC and
first-order topology/convergence path now also pass; inlet physics grading and
cluster execution remain open.

```
[x] Serial SU2 v8.6.0 built; release confirmed with `SU2_CFD --help`
[x] Wedge mesh generated and consumed; SU2 exited successfully
[x] Real history/restart parsed; convergence summary recorded
[x] Restart IDs, coordinates and all structured quad connectivity checked
[x] beta within 2% of theta-beta-M (measured +1.135%)
[x] p2/p1 within 2% of theory (measured +0.037%)
[x] Opt-in test parses the actual run when SU2_REAL_WORKDIR is set
[x] Phase 2 inlet/outlet BCs and segmented boundary faces accepted by SU2
[x] First-order 120×60 inlet residual target and restart topology pass
[x] First-order 180×90 inlet continuation reaches target; topology verified
[ ] Inlet-specific ramp-shock extraction meets both 2% targets
[ ] Higher-order inlet refinement converges
[ ] Slurm dry-run prints a sane sbatch command
[ ] Slurm job COMPLETED on a real cluster
```

The synthetic fixtures remain labelled and separate; the large external solver
outputs are not committed. The wedge-specific result and scope boundary are
recorded in `docs/phase-5-real-wedge-run.md`.

---

## 8. What this document does not do

- It records separate real wedge and first-order inlet runs, with different acceptance scopes.
- It does not claim the Phase 2 inlet physics is validated: the exploratory ramp metrics miss 2%, and higher-order convergence remains open.
- It does not estimate cluster run times. The Slurm ceiling is a guess and is labelled as one.
- It does not promise the container route works. The tag is unverified here.
