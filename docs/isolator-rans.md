# Separate isolator RANS workstream

## Status

A separate SU2 v8.6.0 RANS case generator and structured mesh are implemented.
A **20-time-step local startup run** (10 inner iterations per step) completed
successfully, confirming that SU2 reads the generated mesh/configuration and
advances the SST dual-time RANS solver. This spans only 20 μs, far shorter than
the roughly 1.5 ms duct convective time. It is not a converged flow,
shock-train prediction, or validation result. No Slurm job was submitted.

This work does not change the Phase 2 inlet's Euler model or acceptance criteria.
The inlet CFD evidence and this isolated-duct experiment remain separate.

## Model boundary and assumptions

The standalone duct spans the existing isolator dimensions, 2.4 m long by
0.22 m high. The inlet is a **uniform** state from the current analytic,
calorically-perfect two-ramp chain at Mach 5.5 and 27 km:

| Inlet quantity | Value |
|---|---:|
| Mach | 4.131371 |
| Static pressure | 8,612.922 Pa |
| Static temperature | 357.240 K |
| Velocity | 1,565.371 m/s |
| Reynolds number based on duct height (`Re_H`) | 1.37406 × 10⁶ |

The inlet does not contain a CFD-derived or measured boundary-layer profile; it
starts from the inviscid ramp-chain state and applies a turbulence boundary
condition with 5% intensity and turbulent-to-laminar viscosity ratio 10. The
walls are adiabatic (`MARKER_HEATFLUX=0`), and the closure is SST. These are
explicit exploratory assumptions, not calibrated operating conditions.

The reproducible default outlet static pressure is set to five times the
analytic ramp-chain entry static pressure (43,064.612 Pa). This ratio is a
**test value**, not a combustor back-pressure requirement. Change it with
`ISOLATOR_BACK_PRESSURE_RATIO` when a supported operating condition is supplied.
The case is time-accurate dual-time RANS because an unsteady shock train cannot
be represented by the old steady Euler model.

## Mesh

The default grid is 240 × 120 quadrilaterals. Wall-normal nodes are symmetric
geometric distributions with a 5 μm first-cell height; the generated growth
ratio is 1.143765. This spacing was evaluated in the 20 μs startup field: SU2's reported wall
`y+` ranged from 0.394 to 0.612 (median about 0.459 on the lower wall and 0.459
on the upper wall). That early transient estimate is not a final-grid y+ check;
wall shear and y+ must be reassessed after the unsteady solution develops.

## Generate and run locally

```sh
mkdir -p /tmp/aeroforge-isolator-rans
cd /tmp/aeroforge-isolator-rans
ISOLATOR_BACK_PRESSURE_RATIO=5 \
  npx tsx /path/to/repository/scripts/build-su2-isolator.ts
SU2_CFD /path/to/SU2_CFD isolator.cfg
```

Optional environment controls are `ISOLATOR_NX`, `ISOLATOR_NY` (even),
`ISOLATOR_FIRST_CELL_HEIGHT_M`, `ISOLATOR_BACK_PRESSURE_RATIO`,
`ISOLATOR_TIME_STEP_S`, `ISOLATOR_TIME_ITER`, and `ISOLATOR_INNER_ITER`.
Generated `.cfg`, `.su2`, and solver outputs should stay in the chosen workdir,
not Git.

The implementation is in `src/lib/isolatorRans.ts`; its case writer is
`scripts/build-su2-isolator.ts`. The 5 focused tests cover the derived inlet
state, wall spacing, mesh markers, RANS config, and invalid inputs.

## Actual smoke run and limitations

With the default 28,800-cell grid and 20 physical time steps / 10 inner
iterations per step, SU2 v8.6.0 exited successfully at the configured time
limit. At time step 19, inner iteration 9, log10 residuals were approximately
`rms[Rho] = -2.715`, `rms[RhoE] = +3.494`, `rms[k] = +0.121`, and
`rms[omega] = +6.435`; these are plainly not converged. Centerline pressure remained about 8.76–8.88 kPa during the 20 μs startup
interval (about 1.3% of the entry-flow duct convective time); no response to the
outlet condition is evident in that short field. No shock-train length,
terminal-shock position, separation, pressure recovery, grid/time convergence,
or physics metric is established.

The next RANS steps, before interpreting any result, are:

1. Replace the exploratory back-pressure ratio and inflow turbulence assumptions
   with a documented operating point or a clearly labelled sensitivity range.
2. Run for multiple duct convective times (`L/U ≈ 1.53 ms`, about 1,530 steps
   at the current `1 μs` step), then perform time-step and inner-iteration
   studies; track pressure profile, shock position/length, wall shear, and mass
   conservation through physical time.
3. Compute `y+` from the resulting wall shear and refine the near-wall grid until
   the SST wall-resolution criterion is met.
4. Repeat on a refined streamwise and wall-normal mesh, and compare with an
   independently sourced isolator/shock-train benchmark before making a physics
   claim.

The sandbox has no `sbatch`, `squeue`, or `sacct` executable and no connected
Slurm controller. Per the requested scope, no fake/local Slurm run is substituted
for cluster execution. The generated RANS case has **not** been submitted to a
cluster.
