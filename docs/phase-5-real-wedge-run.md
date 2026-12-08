# Real SU2 wedge verification — 2026-12-08

## Outcome

A **real serial SU2 v8.6.0 run** of the structured M=5.5, 10° inviscid wedge completed and passed the documented 2% shock-angle and static-pressure-ratio criteria. This establishes the external-solver path for this wedge benchmark only; it does **not** establish that the Phase 2 scramjet-inlet case runs.

| Check | Measured | Reference / requirement | Result |
|---|---:|---:|---|
| SU2 release | 8.6.0 “Harrier” | v8.6.0 | PASS |
| Solver | `SU2_CFD`, serial build, Euler | real external executable | PASS |
| Convergence | inner iteration 469; `rms[Rho]` = −8.009653 (log10); 7.377 decades dropped | residual target −8 | PASS |
| Mesh | 200×100 quads; 20,301 nodes; 20,000 cells | valid structured wedge | PASS |
| Restart point count/order | 20,301 IDs in sequence; all cell connectivities checked | match input mesh | PASS |
| Restart coordinate match | maximum absolute difference `5.551115123125783e-17 m` | ≤ `1e-12` scaled tolerance | PASS |
| Shock angle β | 18.5956° vs exact 18.3869°; +1.135% | within 2% | PASS |
| Static pressure ratio p₂/p₁ | 3.3460 vs exact 3.3448; +0.037% | within 2% | PASS |

The restart contains nodal coordinates and conservative variables (`Density`, `Momentum_x`, `Momentum_y`, `Energy`), not a written pressure field. Pressure was recovered from the conservative state with γ = 1.4. The shock finder samples 133 structured columns and takes median angle and pressure-ratio estimates. Reshaping is permitted only after the checker confirms sequential `PointID`s, matches every restart coordinate to the input mesh point at that index, and validates all 20,000 row-major quadrilateral connectivities.

## Reproduce the run

With a serial SU2 8.6.0 binary and this repository's Node dependencies installed:

```sh
./scripts/su2-wedge-run.sh --su2-bin /path/to/SU2_CFD
```

The harness generates `build/su2-wedge/{wedge.cfg,wedge.su2}`, runs the external solver, checks that `history.csv` and `restart.csv` exist, then parses and grades the real files. Run outputs are ignored by Git. The builder is `scripts/build-su2-wedge.py`; the result checker is `scripts/check-su2-results.ts`.

The solver used for this run was built from the SU2 v8.6.0 source tag as a serial Release build (MPI, CGNS and TecIO disabled). The source archive, build tree, Meson/Ninja environment and binary were under `/tmp` and are ephemeral; no SU2 binary or generated solver data is checked into the repository. SU2 was observed to print `SU2 v8.6.0 "Harrier"` for `--help` and its run log ended with `Exit Success (SU2_CFD)`.

## Scope and remaining work

This benchmark validates the wedge mesh, solver execution, actual output parsing, restart ordering/topology, and acceptance comparisons. It does not establish inlet-physics accuracy. The separate default Phase 2 inlet now has a first-order residual-converged run and verified topology, but its exploratory shock metrics miss the 2% criteria and higher-order runs under the intended far-field boundary still miss the residual gate. A sensitivity run with an all-supersonic top boundary reached the gate but had backflow and is not an accepted inlet result. See [`phase-5-inlet-run.md`](./phase-5-inlet-run.md) for the exact inlet measurements. No Slurm cluster job was submitted. The separate isolator RANS scaffold is documented in [`isolator-rans.md`](./isolator-rans.md) and remains unvalidated.
