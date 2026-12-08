// Emits a SU2 case file + ASCII mesh for the Phase 2 inlet.
//
// These are build artefacts (CI generates them to validate the writer); the app
// generates the same content in the browser for download.

import { writeFileSync } from 'node:fs';
import { inletMeshFor } from '../src/lib/inletSolve';
import type { InletJSpacing } from '../src/lib/inletMesh';
import { DEFAULT_INLET } from '../src/lib/inlet';
import { writeSu2Mesh, describeSu2Mesh } from '../src/lib/su2Mesh';
import { writeSu2Case } from '../src/lib/su2Case';
import { atmosphereAt } from '../src/lib/atmosphere';

const d = DEFAULT_INLET;
const envPositiveInteger = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}`);
  }
  return value;
};
const nx = envPositiveInteger('SU2_NX', 120);
const ny = envPositiveInteger('SU2_NY', 60);
const iterations = envPositiveInteger('SU2_ITERATIONS', 10000);
const spacing = process.env.SU2_J_SPACING ?? 'cosine';
if (spacing !== 'cosine' && spacing !== 'uniform') {
  throw new Error(`SU2_J_SPACING must be cosine or uniform, got ${JSON.stringify(spacing)}`);
}
const jSpacing: InletJSpacing = spacing;
// Same builder the browser solver uses, so the exported mesh provably matches.
const mesh = inletMeshFor(d, nx, ny, jSpacing);

writeFileSync('inlet.su2', writeSu2Mesh(mesh));
writeFileSync(
  'inlet.cfg',
  writeSu2Case({
    design: d,
    atmosphere: atmosphereAt(d.altitudeM),
    meshFilename: 'inlet.su2',
    iterations,
  }),
);

console.log(`mesh: ${nx}×${ny} (${jSpacing} j-spacing)`, JSON.stringify(describeSu2Mesh(mesh)), `iterations: ${iterations}`);
