# Standards and dependency due diligence — integration batch

**Review date:** 2026-12-08. This is a repository-level inventory, not a standards-compliance assessment or legal opinion.

## Standards/reference inventory

An internal search found the following standard/reference labels in the implementation and legacy panels. No authoritative standard, full AIAA paper, or controlled MMPDS volume was available in the repository for clause-level verification. Therefore the rules below are **not represented as compliance results**; the Validation panel now states this visibly, shows all reference cards as `UNVERIFIED`, and no longer displays the invented 92–98% compliance radar.

| Reference | In-repo usage found | Evidence status / next action |
| --- | --- | --- |
| AIAA-2001-1793 | Isolator length/height label in `src/lib/inletDesign.ts` | Paper/claim mapping unverified; retrieve the paper, identify the exact chart/equation and assumptions, and review for applicable inlet geometry. |
| AIAA-2004-3351 | Legacy knowledge-map / validation-panel label | Citation authenticity and each pressure-recovery, capture, and shock-alignment criterion unverified. Remove or cite exact pages/figures before reuse. |
| AIAA-2006-8134 | Mass-capture ratio label in inlet rules | Reference suitability and the `>0.90` threshold unverified; no CFD-derived mass capture exists in this app. |
| MIL-E-5007D | Inlet recovery rule and knowledge query | Applicability to this supersonic inlet, revision/status, and threshold provenance unverified. Do not describe a computed rule as MIL compliance. |
| AMS 4928 / AMS 5662; MMPDS-2022 | Material source labels in `src/lib/materials.ts` | Material notes explicitly say they are not design allowables. Confirm exact product form, heat treatment, temperature, environment, and allowable tables from controlled source/supplier data. |
| AS9100D | Traceability and legacy compliance labels | No clause mapping or quality-management-system audit. UI label changed to `TRACEABILITY PREVIEW · NOT AUDITED`; no certification claim is made. |
| NASA-CR-195446; AIAA-2026-0341 / AIAA-2026-1842 and other paper labels | Static demo graph / validation panel | Not indexed or independently retrieved. Removed fabricated live-index counts/timestamps and mark the reference map as illustrative; unknown claims remain unverified. |

The exact operating envelope, certification applicability, current revisions, and authorized interpretations must be established by the engineering owner and, where needed, standards holders/counsel. Passing a numerical heuristic is not standards compliance.

## Dependency/license inventory

- Added a Python 3.11 lock at `integration/requirements.lock` for the API, test tools, CadQuery/OCP, Gmsh, and audit tool. `pip-audit -r integration/requirements.lock` returned **No known vulnerabilities found** on 2026-12-08. Re-run on every lock change; this is a snapshot, not a guarantee.
- PyPI package metadata for CadQuery 2.5.2 declares Apache Public License 2.0; Gmsh 4.13.1 declares GPLv2+. This metadata is inventory only, not a legal interpretation. The Python OCP wheel did not expose a clear license expression in its installed metadata. Gmsh's Python API and the transitive native OCP/Gmsh libraries need counsel's distribution/linking review before packaging/shipping.
- Direct tool versions are enforced in code (`CadQuery 2.5.2`, `Gmsh 4.13.1`, `SU2 8.6.0`). Python packages are exact-pinned; the Docker base image uses a fixed tag but not an immutable digest, and Debian package versions are not fully locked. The final OCI image digest, OS package inventory and wheel hashes must be captured before an external result can be called fully reproducible.
- SU2's own licensing/build identity was not re-audited here because no SU2 binary/source checkout is available in this runtime. Existing repository documentation describes the selected release as LGPL; verify the exact source release/license file and any bundled libraries at deployment.

## Implementation changes made for honesty

- Removed fake green/red compliance outcomes and the fabricated radar percentages from the Validation panel; it now presents deterministic engineering screens as heuristics only and keeps standards references visibly unverified.
- Replaced the legacy `AS9100D-aligned` label with `TRACEABILITY PREVIEW · NOT AUDITED`.
- Replaced knowledge-panel claims of thousands of indexed records, fake indexing timestamps and unverified standards values with an explicit no-backend/unverified state.
- Added render-level tests to keep those claims from silently returning.

## Still required before a real compliance or licensing claim

1. Obtain authorized source copies and record edition/revision, clause/page, applicability, equation/limit, assumptions, and evidence for each requirement.
2. Have an independent aerospace engineering reviewer approve the requirement-to-code traceability and verification plan; have quality/compliance owners determine AS9100 applicability.
3. Ask qualified counsel to review distribution obligations for CadQuery, OCP, Gmsh, SU2, and transitive native libraries; retain notices/source offers/attribution as required.
4. Retest the locked adapter image and record exact image digest, SBOM, vulnerability output, and native library versions.
