// Generate a standalone, structured 2-D SU2 RANS isolator test case.
// Run from the desired workdir; outputs isolator.cfg and isolator.su2 there.
import { writeFileSync } from 'node:fs';
import {
  buildIsolatorDuctMesh,
  buildIsolatorRansConfig,
  DEFAULT_ISOLATOR_RANS_OPTIONS,
  deriveIsolatorInletState,
  writeIsolatorDuctMesh,
  type IsolatorRansOptions,
} from '../src/lib/isolatorRans';

function positiveNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be finite and positive`);
  return value;
}

function positiveInteger(name: string, fallback: number): number {
  const value = positiveNumber(name, fallback);
  if (!Number.isInteger(value)) throw new Error(`${name} must be an integer`);
  return value;
}

const d: IsolatorRansOptions = {
  ...DEFAULT_ISOLATOR_RANS_OPTIONS,
  nx: positiveInteger('ISOLATOR_NX', DEFAULT_ISOLATOR_RANS_OPTIONS.nx),
  ny: positiveInteger('ISOLATOR_NY', DEFAULT_ISOLATOR_RANS_OPTIONS.ny),
  backPressureRatio: positiveNumber('ISOLATOR_BACK_PRESSURE_RATIO', DEFAULT_ISOLATOR_RANS_OPTIONS.backPressureRatio),
  firstCellHeightM: positiveNumber('ISOLATOR_FIRST_CELL_HEIGHT_M', DEFAULT_ISOLATOR_RANS_OPTIONS.firstCellHeightM),
  timeStepS: positiveNumber('ISOLATOR_TIME_STEP_S', DEFAULT_ISOLATOR_RANS_OPTIONS.timeStepS),
  timeIterations: positiveInteger('ISOLATOR_TIME_ITER', DEFAULT_ISOLATOR_RANS_OPTIONS.timeIterations),
  innerIterations: positiveInteger('ISOLATOR_INNER_ITER', DEFAULT_ISOLATOR_RANS_OPTIONS.innerIterations),
};
const mesh = buildIsolatorDuctMesh(d);
const state = deriveIsolatorInletState();
writeFileSync('isolator.su2', writeIsolatorDuctMesh(mesh));
writeFileSync('isolator.cfg', buildIsolatorRansConfig(d));
console.log(`isolator duct mesh: ${d.nx}×${d.ny} (${d.nx * d.ny} quads)`);
console.log(`duct: ${d.lengthM} m × ${d.heightM} m; first wall cell ${d.firstCellHeightM} m; growth ${mesh.wallNormalGrowthRatio.toFixed(6)}`);
console.log(`ramp-chain inlet: M=${state.mach.toFixed(6)}, p=${state.pressurePa.toFixed(3)} Pa, T=${state.temperatureK.toFixed(3)} K, u=${state.velocityMS.toFixed(3)} m/s`);
console.log(`Re_H=${(state.densityKgM3 * state.velocityMS * d.heightM / state.viscosityPaS).toExponential(5)} (Sutherland viscosity at entry)`);
console.log(`exploratory back pressure: ${d.backPressureRatio} × entry static pressure = ${(state.pressurePa * d.backPressureRatio).toFixed(3)} Pa`);
console.log('Wrote isolator.cfg and isolator.su2. This is a RANS setup, not a validated shock-train result.');
