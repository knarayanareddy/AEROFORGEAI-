# Real SU2 Phase 2 inlet attempt — 2026-12-08

## What changed

The previous generated inlet mesh had a boundary-topology defect: its inlet and
outlet were each emitted as one line spanning 60 grid intervals. Those long
lines did not correspond to volume-cell faces, so SU2 rejected them. The writer
now emits 60 consecutive line elements per side, matching the structured grid.
The case writer now supplies dimensional supersonic inlet state from the design
Mach, static temperature and pressure, plus a supersonic outlet marker.

The default numerical setup is first-order AUSM+-up (`MUSCL_FLOW=NO`) at CFL 2.
That setup was selected after a real test reached SU2's density-residual target;
all inlet mesh and marker changes are checked by unit tests and the v8.6.0 schema
validator.

## Actual default-case result

`./scripts/su2-run.sh` generated the default 120×60 case and ran the external
serial SU2 v8.6.0 solver. SU2 read the 7,381 nodes and 7,200 quads, recognized all
four boundary markers, and reported all volume elements correctly oriented. The
first-order run exited successfully after 7,420 iterations, with
`rms[Rho] = -8.000826` (log10), meeting the configured `-8` target. The output
checker parsed the actual history/restart and verified all 7,200 structured
quad connectivities; restart x/y coordinates matched the mesh exactly at the
printed precision (`0.000e+0` maximum difference).

The solver harness was run in `--topology-only` mode. It deliberately does not
call that an inlet-physics validation: the two-ramp extractor is exploratory and
not calibrated as a graded acceptance check.

## Physics status: not passed

A separate coarse first-ramp scan of the first-order nodal restart estimated
β = 16.370° and p₂/p₁ = 2.269, versus the reference β = 15.852° and
p₂/p₁ = 2.467 (about +3.3% and −8.0%). A new inlet-specific extractor now
reports both ramp waves from this same restart:

| Ramp | Samples | β measured / reference | p₂/p₁ measured / reference | Relative errors |
|---|---:|---:|---:|---:|
| 1 | 23 | 16.495° / 15.852° | 2.274 / 2.467 | β +4.05%; pressure −7.82% |
| 2 | 8 | 17.484° / 16.573° | 1.691 / 1.890 | β +5.50%; pressure −10.56% |

These are exploratory diagnostics from a coarse, first-order solution, not an
accepted result. The extractor now detects compression jumps from broad
Mach-cone-to-60° geometric bounds and angle continuity; analytic shock angles
are used only for the reported comparison. It remains diagnostic rather than an
acceptance gate because it has not been calibrated across grid refinement or a
converged higher-order field, and the plateau probes are coarse. Both ramps
remain outside the stated 2% targets.

## First-order mesh refinement check

A 180×90 inlet grid (16,200 quads) was generated from the same geometry. Its
fresh first-order run reached `rms[Rho] = -6.797627965` at 12,000 iterations,
still decreasing but short of target. An ASCII-restart continuation then met the
`-8` target at continuation iteration 2,939 (`rms[Rho] = -8.000154896`; 14,940
iterations across both stages). All 16,200 connectivity rows were verified and
restart coordinates matched the mesh to `0.000e+0 m`.

| Mesh | Ramp | β error | p₂/p₁ error |
|---|---:|---:|---:|
| 120×60 cosine | 1 | +4.05% | −7.82% |
| 120×60 cosine | 2 | +5.50% | −10.56% |
| 120×60 uniform-j | 1 | +3.90% | −12.96% |
| 120×60 uniform-j | 2 | +6.80% | −13.72% |
| 180×90 cosine | 1 | +3.51% | −10.31% |
| 180×90 cosine | 2 | +4.71% | −14.45% |

Comparing the cosine 120×60 and 180×90 runs, the finer grid slightly reduces
the angle errors but increases pressure-ratio errors. Uniform j-spacing at
120×60 does not improve both metrics either. None of these first-order fields
meets the 2% targets, and these runs do not establish grid convergence. Do not
interpret the extractor as a validated inlet grade.

The case builder now accepts `SU2_NX`, `SU2_NY`, `SU2_J_SPACING` (`cosine` or
`uniform`) and `SU2_ITERATIONS` environment variables (defaults remain 120, 60,
cosine and 10,000); for example:

```sh
SU2_NX=120 SU2_NY=60 SU2_J_SPACING=uniform SU2_BIN=/path/to/SU2_CFD ./scripts/su2-run.sh --workdir build/inlet-uniform
```

That fresh-start harness correctly exits nonzero if the residual target is not
met. The documented refinement result required continuation from its generated
`restart.csv` with `RESTART_SOL= YES`, `READ_BINARY_RESTART= NO`, and
`SOLUTION_FILENAME= restart` before the convergence/topology checker passed.

Higher-order attempts did not converge: second-order AUSM+-up plateaued around
`rms[Rho] = -5.55` after 20,000 iterations when initialized from freestream; a
restart-initialized second-order run at CFL 2 also stalled near `-5.55` after
10,000 iterations. HLLC/MUSCL at CFL 2 reached only `-4.36` after 10,000
iterations. A further second-order AUSM+-up trial initialized from the
first-order restart at CFL 0.5 ran 12,000 iterations but ended at
`rms[Rho] = -4.837240884` and failed the `-8` residual gate; the restart
coordinates and all 7,200 quad connectivities still passed topology checks.
This lower-CFL trial is not evidence of improvement. It was initialized from the
first-order `restart.csv` with `RESTART_SOL= YES`, `READ_BINARY_RESTART= NO`,
`SOLUTION_FILENAME= restart`, `MUSCL_FLOW= YES`,
`SLOPE_LIMITER_FLOW= VENKATAKRISHNAN`, `CFL_NUMBER= 0.5`, and `ITER= 12000`;
other case settings were unchanged.

Further higher-order trials started from the converged 180×90 first-order
restart unless noted:

| Flux / limiter | CFL strategy | Iterations | Final `rms[Rho]` | Outcome |
|---|---|---:|---:|---|
| AUSM+-up / Barth–Jespersen | fixed 1.0 | 12,000 | −4.695755 | plateau; target missed |
| AUSM+-up / Barth–Jespersen | adaptive, 0.5–4.0 | 12,000 | −4.994235 | plateau; target missed |
| HLLC / Barth–Jespersen | adaptive, 0.5–4.0 | 12,000 | −5.159562 | oscillatory; target missed |
| AUSM+-up / Venkatakrishnan | adaptive, 0.05–2.0, initial 0.2 | 12,000 | −5.353040 | plateau; target missed |
| AUSM+-up / Barth–Jespersen | fixed 0.2, continued from second-order field | 8,000 | −4.490503 | residual worsened; target missed |
| AUSM+-up2 / Venkatakrishnan–Wang | adaptive, 0.5–4.0 | 261 | NaN | diverged |

The topology checker still passed for the completed plateau/oscillation trials;
the AUSM+-up2 run diverged before producing an accepted output. SU2 may return
zero at an iteration limit, so the residual checker—not process status—decides
whether a run meets the convergence target.

## Initial diagnosis of the high-order plateau

The repeated high-order failures do **not** establish that convergence is
impossible. The runs retain the same marker definitions (supersonic inlet and
outlet, far-top, and Euler walls); every tested configuration passes the SU2
v8.6 schema. Mesh preprocessing reports correctly oriented cells and minimum
orthogonality near 77°.

To test whether wall-normal stretching is the main cause, the builder now offers
`SU2_J_SPACING=uniform` as a controlled diagnostic; the default remains cosine.
At 120×60, uniform j-spacing cuts the maximum dual-control-volume face-area
aspect ratio from 562.28 to 23.1176 and the maximum sub-volume ratio from 3.1826
to 1.0618. The first-order run then reaches `rms[Rho] = -8.017639` at iteration
884, versus iteration 7,420 on the cosine grid. This is strong evidence that
cosine-grid stretching impedes even the first-order solve.

It does not, by itself, explain the higher-order failure. On the uniform grid,
second-order AUSM+-up with Venkatakrishnan at CFL 2 ended at `rms[Rho] =
-4.854291` after 12,000 iterations; a restart continuation ended at `-4.673822`
after another 12,000. Barth–Jespersen at the same CFL ended at `-5.003685` after
12,000. None met the gate. For the two second-order uniform-grid restarts, the
final log10 energy residuals were positive (`+1.339` and `+1.183`) while the
first-order uniform case ended at `-2.033`, pointing to an energy-equation
instability/oscillation rather than a simple density residual floor.

The last 10% of adaptive high-order runs on the cosine 180×90 grid also spans
ranges rather than sustained decay:

| Run | `rms[Rho]` range over last 10% |
|---|---:|
| AUSM+-up / Barth–Jespersen, adaptive | −5.099 to −4.951 |
| HLLC / Barth–Jespersen, adaptive | −5.328 to −5.118 |
| AUSM+-up / Venkatakrishnan, low-CFL adaptive | −5.447 to −5.320 |

This is consistent with nonlinear plateau/oscillation. The grid experiment
shows that clustering matters, but it is not sufficient to yield a higher-order
pass; flux/limiter and energy residual behavior still need diagnosis. Boundary
markers are present and schema-valid, though boundary sensitivity remains an
open controlled test. Keep the residual target fixed.

## Spatial localization: uniform 120×60 second-order Venkatakrishnan run

To locate the residual field, the same second-order run was repeated from the
uniform-grid first-order restart with `VOLUME_OUTPUT` including `RESIDUAL`.
The repeat completed 12,000 iterations and reproduced the failed gate
(`rms[Rho] = -4.854291`; log10 energy residual `+1.338594`). A small, explicitly
diagnostic parser is available as `scripts/analyze-su2-residual-map.py`; for
example:

```sh
python3 scripts/analyze-su2-residual-map.py \
  /tmp/su2-inlet-uniform-secondorder-resmap-120x60/vol_solution.vtk \
  --nx 120 --ny 60
```

Pointwise energy residuals are sharply localized near the upper boundary and
outlet, not around the cells with the largest geometric edge-ratio metric. The
top three nodal rows contain 86.38% of the energy-residual squared norm; within
the upper downstream section (`x >= 3.454 m`) their energy-residual RMS is
201.06 and the maximum absolute value is 862.91. The global RMS is 21.81. The
largest point is `(x,y) = (3.6651, 0.5692) m`, at `(i,j)=(101,59)`, with
`Residual_Energy = 862.91`, `Residual_Density = 5.34e-4`, and residual-momentum
magnitude 1.001. The same point ranks first for all three residual fields;
additional top energy-residual nodes cluster along the top two rows from about
`x=3.7` to the outlet. This is a spatial correlation among the fields, not a
causal diagnosis.

As a same-mesh comparison, the first-order uniform run has global energy RMS
0.009264 (log10 `-2.033`); only 1.29% of its energy-residual squared norm is in
the top three rows, and its largest energy residual instead lies at the outlet
near `x=4.425 m`, around mid-height. Its global residual-momentum magnitude
RMS is `1.06e-5`, versus `2.51e-2` for the second-order run. Thus the
second-order residual hot spot is not simply an unchanged first-order outlet
pattern.

A geometric check of the 7,200 quads gives median edge-length ratio 9.96, p99
11.52, maximum 11.69, minimum cell angle 77.00°, and p1 angle 77.84°. The
highest edge-ratio cells are the column near `x=2.039 m` at the lower inlet;
none of the top 100 cells ranked by this edge-ratio measure overlaps the top 100
cells ranked by a four-vertex energy-residual proxy. These are geometric
summaries, not SU2's dual-control-volume face-area metric, and the ratio is
influenced by the designed cell dimensions. The result argues against
co-location with an obvious bad-angle cell, but does not rule out other
mesh/discretization effects. Do not label the residual hot spot or geometry as
the cause.

This residual-map setup has a first-order counterpart in
`/tmp/su2-inlet-uniform-firstorder-resmap-120x60/` (same mesh and VTK fields).
No high-order pass resulted: topology is verified, but `rms[Rho]` remains above
the `-8` threshold. The residual-map tool is exploratory and does not change
the convergence or physics acceptance gates.

## Boundary-treatment sensitivity and grid comparison

For a one-factor boundary sensitivity, three 120×60 second-order
AUSM+-up/Venkatakrishnan runs started from the same saved restart, retained
CFL=2, geometry, freestream, ramp/wall markers and iteration controls, and
changed only one open-boundary treatment at a time. SU2 v8.6.0 schema checks
passed for all cases:

| Open-boundary treatment | Final iteration | `rms[Rho]` | Result |
|---|---:|---:|---|
| `far_top` far-field; supersonic outlet at exit | 11,999 | −4.674 | failed −8 gate |
| `far_top` far-field; fixed exit pressure 1847.436 Pa | 11,999 | −4.674 | failed −8 gate; restart identical to far-field control at written precision |
| `far_top` also treated as supersonic outlet; exit unchanged | 1,434 | −8.002 | residual gate reached; topology verified |

The supersonic-outlet treatment at `far_top` is not a physically acceptable
replacement for far-field on this mesh: on the converged output, 26 of the 53
open-top nodes have negative outward-normal velocity (backflow), despite local
Mach remaining supersonic. It is retained only as a sensitivity experiment.
It does not establish convergence for the intended far-field boundary model.
The separately tested fixed-pressure exit makes no measurable difference from
the supersonic exit in the far-field control run, consistent with low exit
sensitivity in this supersonic-outflow case. Geometry and all physical design
inputs were held fixed in these treatments.

Restoring the intended far-field condition as a continuation from the
supersonic-top result did not preserve the residual pass: after 12,000 steps it
ended at `rms[Rho] = -4.603`. A same-mesh continuation at CFL=0.2 also worsened
the residual, ending at `-3.429` after 8,000 steps. Thus the favorable residual
under the all-supersonic-outlet treatment does not transfer to the intended
far-field problem.

An 180×90 uniform-j second-order run using the supersonic-top sensitivity
condition reached only `rms[Rho] = -5.973` at iteration 11,999; topology passed,
residual failed. Continuing that field at CFL=0.2 worsened to `-3.429` after
8,000 iterations. The exploratory ramp extractor on its last-written 180×90 restart checkpoint
(output frequency 500; the history continued to iteration 11,999) returned
16.034° / 2.477 for ramp 1 and 17.102° / 1.871 for ramp 2. These are not
final-field or converged-field physics results and do not rescue the run.

For transparency, exploratory extraction on the 120×60 converged
supersonic-top field gives:

| Ramp | Measured β / analytic β | Measured pressure ratio / analytic ratio | Relative errors |
|---|---:|---:|---:|
| 1 | 15.969° / 15.852° | 2.4763 / 2.4666 (`p₂/p₁`) | β +0.74%; pressure +0.40% |
| 2 | 17.362° / 16.573° | 1.8709 / 1.8901 (`p₃/p₂`) | β +4.76%; pressure −1.02% |

This is still not inlet physics validation: the top-boundary treatment has
backflow, ramp 2 angle misses the 2% requirement, and no second-grid
higher-order field met the residual gate. The two-ramp extractor remains
exploratory and is not promoted to an acceptance gate.

## Reproduce and next work

```sh
SU2_BIN=/path/to/SU2_CFD ./scripts/su2-run.sh --workdir build/su2-run
```

The harness now generates the segmented boundaries and inlet/outlet BCs, runs
SU2, requires output artifacts, then parses and checks convergence and restart
topology. It does not report shock accuracy as passed. Remaining work, with
residual/topology and physics validation kept separate:

1. Continue controlled tests of boundary treatment and numerics for the
intended far-field model. The all-supersonic `far_top` sensitivity run met the
residual target but has backflow and is not an acceptable physical setup; the
far-field continuation still fails `rms[Rho] <= -8`. Keep the gate fixed and
change one factor per run.
2. Obtain a higher-order inlet run that meets the residual gate with the intended
physical boundary model; verify topology independently. A successful topology
check or solver exit code alone is insufficient.
3. On that converged field and a refined grid, compare both ramp shocks with the
analytic chain (`β1=15.852°`, `p2/p1=2.467`; `β2=16.573°`, `p3/p2=1.890`).
Require both shock-angle and successive pressure-ratio errors to be within 2%
on both grids before claiming inlet physics validation.
4. Calibrate the exploratory extractor against resolution and convergence
before promoting any shock measurement to an acceptance check. Do not use it as
a gate until calibrated.
5. Slurm execution remains future work: the sandbox has no scheduler client or
cluster and no substitute mock run was made. The separate isolator workstream
has started as an experimental SST RANS scaffold with only a two-step smoke run;
its assumptions, missing validation, and next steps are in `docs/isolator-rans.md`.
Neither effort changes the Phase 2 inlet-validation evidence.

Raw solver output and binaries remain outside Git under `/tmp`.
