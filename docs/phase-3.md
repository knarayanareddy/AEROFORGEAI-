# Phase 3 — SU2 sidecar: what was built, and what was not

**Status: the default Phase 2 inlet has a first-order SU2 run that reached the
residual target and passed restart-topology checks, but exploratory ramp-shock
metrics miss the 2% criteria. Higher-order runs under the intended far-field
setup still miss the residual gate; one all-supersonic-top sensitivity run met
it but showed backflow and is not a valid physical-boundary result. A separate
structured M=5.5, 10° SU2 v8.6.0 wedge benchmark passes both 2% gates. The
standalone isolator SST RANS scaffold is experimental and unvalidated; see
[`isolator-rans.md`](./isolator-rans.md).**

> The wedge evidence is in [`phase-5-real-wedge-run.md`](./phase-5-real-wedge-run.md);
> the inlet execution and numerical limits are in
> [`phase-5-inlet-run.md`](./phase-5-inlet-run.md). Inlet boundary setup has been
> repaired; inlet shock accuracy is not yet validated.

That distinction is the whole of this document. The previous phases ended with a
number that could be checked against theory. This one does not, and pretending
otherwise would be the single most damaging thing this project could do — a
plausible `.cfg` cited later as if it had produced a result.

---

## 1. What "sidecar" was supposed to mean, and what changed

The roadmap's Phase 3 is: *when the structured-grid Euler solver stops being
adequate, hand the case to SU2.* Phase 2 established exactly where it stops — the
isolator, where a shock train needs unsteadiness, viscosity and a back-pressure
boundary.

The intended deliverable is a working SU2 run of the Phase 2 inlet, cross-checked
against the in-browser solver on both ramp shocks. A first-order run now reaches
the residual target and has verified restart order/topology, but the measured
first-ramp values miss the 2% targets; the Phase 2 physics validation is still
open.

### Why the inlet physics is still not verified

Prebuilt SU2 release assets are served from `objects.githubusercontent.com`, which
is outside this sandbox's network allowlist. SU2 v8.6.0 was therefore built
serially from its source archive, and the separate wedge benchmark passed.

The initial inlet attempt exposed two input defects: missing supersonic
inlet/outlet marker definitions and side markers spanning multiple cell faces.
Both are now fixed, and SU2 consumes the generated mesh. First-order AUSM+-up
reaches `rms[Rho] = -8.000826`; however, exploratory shock estimates are outside
tolerance. Second-order AUSM+-up and HLLC trials plateaued before the residual
target. See `docs/phase-5-inlet-run.md` for exact measurements and reproduction.

---

## 2. What *was* possible, and why it is worth something

`codeload.github.com` *is* reachable, so the complete SU2 v8.6.0 source tree can be
fetched. That source contains two things that are better than guesses:

- **The option registry**, `Common/src/CConfig.cpp` — every registered config key
  via `add*Option("NAME", …)`.
- **The enum maps**, `Common/include/option_structure.hpp` — every accepted enum
  spelling, e.g. `Upwind_Map` containing `AUSMPLUSUP`.

And the mesh reader source settles a question that would otherwise be a silent
bug: `CSU2ASCIIMeshReaderFVM.cpp` shows exactly how the ASCII format is parsed.

From that, this phase delivers a schema-checked inlet case and mesh writer. The
separate wedge and a first-order inlet case have both been run; the inlet run
reached the residual target, while inlet physics accuracy remains unvalidated.

### Why key-name validation is not cosmetic

SU2 silently ignores an unrecognised config key. A typo does not raise — the
solver falls back to the default and computes something else. `"CFL_NUBMER"` would
leave the CFL at its default value with no warning at all. For a file that is
going to be handed to a solver whose output matters, "it opens" proves nothing.

So the check is: every key emitted must exist in the registry mined from the
source, and every enum-style value must be a member of the maps.

---

## 3. The extracted schema

`oracle/su2_schema.py --extract <SU2 source tree>` produces
`oracle/su2_schema.json`:

| | |
|---|---|
| Registered options | **770** |
| Enum maps | 112 |
| Enum values | 510 |

CI re-extracts from a freshly downloaded v8.6.0 tree and asserts the committed
schema is identical. If SU2 renames an option, the job fails at the schema rather
than quietly emitting a case the solver ignores.

### Current case file

33 keys, all registered, all enum values known:

```
ok    33 config keys all registered, all enum values known
ok    mesh structure (NDIME/NPOIN/NELEM/NMARK, VTK quad type)

RESULT: PASS
```

The validator is also tested *negatively* — a deliberately misspelled key and a
deliberately wrong enum value must both be rejected, and CI runs that check. A
validator that accepts everything is worse than none.

---

## 4. The mesh writer, and the bug it avoided

The Phase 2 inlet mesh is written as SU2 ASCII. Two details came from the source,
not from memory:

1. **`NPOIN` lines are coordinates only** — `x y` in 2D, no node id. (Confirmed at
   `CSU2ASCIIMeshReaderFVM.cpp:362-378`.)
2. **Quads are in ring order, not VTK diagonal order.** This one matters.
   `CQuadrilateral::Change_Orientation()` does `std::swap(Nodes[1], Nodes[3])`,
   which is only a valid edge swap if the quad is stored as a ring
   (`n0,n1,n2,n3` around the perimeter). Under VTK's `(0,1,3,2)` convention the
   same swap crosses the quad.

   A wrong winding does **not** produce a parse error. It produces inverted or
   self-intersecting elements and a silently wrong answer. The test suite asserts
   ring adjacency directly (`n1-n0 == 1`, `n2-n1 == nx+1`, …) and asserts
   positive shoelace area for every element.

Markers are derived from the **same predicates the TypeScript solver uses**
(`inletMeshFor` is shared), so the exported mesh cannot disagree with the mesh
that was actually solved:

```
NMARK= 4
  wall      187 edges   (ramps + isolator floor + cowl inner surface + ceiling)
  far_top    53 edges   (open top ahead of the cowl lip)
  inlet       1 edge
  outlet      1 edge
```

The `far_top` split is not bookkeeping. Phase 2 found that imposing freestream
above the ramp shocks stalls the solve indefinitely; the corresponding SU2 mistake
is tagging that surface as a wall, which would put a solid boundary where the
shocks must leave the domain.

---

## 5. Verification status: precise

| Item | Status | Evidence |
|---|---|---|
| SU2 binary | **built temporarily from v8.6.0 source** | serial Release binary under `/tmp`; not shipped with the repository |
| SU2 first-order run of the inlet | **converged to residual target** | 7,420 iterations; `rms[Rho] = -8.000826`; topology checker passed |
| Inlet shock accuracy | **not validated** | first-ramp exploratory scan: β +3.3%, p₂/p₁ −8.0%; second-order trials did not converge |
| SU2 run of the separate wedge benchmark | **passed** | see `docs/phase-5-real-wedge-run.md`; actual restart and physics checks passed | |
| Case option names valid | **yes** | 33/33 against the v8.6.0 registry |
| Case enum values valid | **yes** | against 510 extracted values |
| Schema matches SU2 source | **yes** | CI re-extracts and diffs |
| Mesh structure valid | **yes** | NDIME/NPOIN/NELEM/NMARK, VTK type 9 |
| Quad winding correct | **yes (by construction + test)** | ring-order adjacency, positive area |
| Inlet mesh consumed by SU2 | **yes** | SU2 read 7,200 quads after segmented side faces were added |
| Wedge mesh consumed by SU2 | **yes** | SU2 read 20,000 quads; all volume and surface orientations were valid |
| Solver agreement TS ↔ SU2 for inlet | **not passed** | coarse first-order scan misses the 2% gates; higher-order runs still needed |

The inlet mesh is now consumed by SU2 and its restart topology is checked. That
proves input/output connectivity, not correct ramp-shock physics; the inlet still
misses the documented accuracy targets.

---

## 6. What the artifacts say about themselves

Every generated case file states that generating a config is not a solver or
inlet-physics verdict. The UI labels its download `NOT VALIDATED`: a preliminary
first-order default run exists and passed topology, but its exploratory shock
metrics miss the 2% criteria, and higher-order runs did not converge. Tests keep
that caveat visible and reject success language.

The CEP bundle now carries `su2/inlet.su2` and `su2/inlet.cfg`, and the bundle
verifier checks that the manifest description repeats the caveat. The
`su2/inlet.su2` artifact is 502,888 bytes and hashes correctly against the
manifest.

---

## 7. What it would take to close this

In order, cheapest first:

1. **Get a higher-order inlet solve to converge.** The segmented mesh and
   supersonic inlet/outlet BCs now run; first-order AUSM+-up reaches the residual
   target, while second-order AUSM+-up and HLLC have not. Investigate grid
   clustering, flux/limiter settings and continuation without relaxing the
   convergence gate.
2. **Cross-check both ramp shocks on the same mesh.** The first-ramp exploratory
   scan is β = 16.370° and p₂/p₁ = 2.269 vs exact β = 15.852° and p₂/p₁ = 2.467.
   Those estimates are outside tolerance and not accepted. An exploratory
   two-ramp extractor now reports both shocks using geometric bounds and angle
   continuity, with theory used only for comparison. Calibrate its plateau probes
   across mesh refinement, then compare both ramps against the turning chain
   after a converged higher-order run before treating it as an acceptance gate.
3. **Separate isolator workstream (experimental scaffold started).** A shock
   train needs `SOLVER= RANS`, a turbulence model, a wall-resolved mesh
   (y⁺ ~ 1), time resolution and a specified back-pressure outlet. This is a
   different mesh and problem, not a Phase 2 setting. `docs/isolator-rans.md`
   records the new standalone SST RANS setup and its two-time-step smoke test;
   the back-pressure and turbulence inputs remain exploratory, no `y+` has been
   measured, and no shock-train physics is validated. The Phase 2 inlet
   acceptance scope remains unchanged.

---

## 8. Files

| File | Purpose |
|---|---|
| `src/lib/su2Mesh.ts` | SU2 ASCII writer; markers from the shared geometry predicates |
| `src/lib/su2Case.ts` | v8.6 case file, with the inlet physics-verdict caveat in its header |
| `src/lib/su2Mesh.test.ts` | 12 tests: structure, ring ordering, winding, markers |
| `src/lib/su2Case.test.ts` | tests assert that generated status text does not overclaim inlet physics validation |
| `oracle/su2_schema.py` | Extracts and validates against the SU2 source registry |
| `oracle/su2_schema.json` | 770 options, 112 maps, 510 enum values, v8.6.0 |
| `scripts/build-su2-case.ts` | Emits the Phase 2 inlet case + mesh CI validates |
| `src/lib/isolatorRans.ts` | Separate isolated-duct SST RANS mesh/state/config builder |
| `scripts/build-su2-isolator.ts` | Emits an exploratory standalone isolator case |
| `docs/isolator-rans.md` | RANS assumptions, smoke-run evidence and validation gaps |
| `.github/workflows/ci.yml` | `su2` job: fetch source, diff schema, validate, reject a broken case |

---

## 9. Honest summary

The roadmap said the isolator finding triggers the SU2 sidecar. It does — and the
sidecar's *inputs* now exist, generated from the same geometry the browser solver
used, with every option name checked against SU2's own source and every byte
hashed into the CEP manifest.

A real, residual-converged first-order SU2 solution exists for the Phase 2 inlet,
and its restart ordering/topology is checked. What is not established is inlet
physics agreement: exploratory shock estimates miss 2%, and higher-order runs
under the intended far-field boundary still miss the residual gate. One altered
top-boundary sensitivity run met that gate but had backflow, so it is not an
accepted inlet result. The separate isolator RANS case has only a short
startup run; no shock-train result is validated. Phase 2's β = 15.910° remains a
browser-solver result and has not been matched by an accepted SU2 inlet result.
