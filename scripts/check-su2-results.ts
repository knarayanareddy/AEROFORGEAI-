// Grade a real, structured SU2 wedge run against exact oblique-shock theory.
// The restart is only reshaped after its PointID order and coordinates have been
// checked against the source SU2 mesh and its quadrilateral connectivity.
//
// Usage:
//   npx tsx scripts/check-su2-results.ts --workdir build/wedge --mesh wedge.su2
//   npx tsx scripts/check-su2-results.ts --workdir fixtures/su2 --synthetic

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import {
  convergenceSummary,
  missingEulerFields,
  nonPositivePressure,
  parseHistoryCsv,
  parseRestartCsv,
  pressureFromConservative,
  extractStructuredShock,
} from '../src/lib/su2Results';
import { obliqueShock, thetaMaxDeg } from '../src/lib/obliqueShock';

interface Args {
  workdir: string;
  synthetic: boolean;
  mach: number;
  theta: number;
  json: boolean;
  history: string | null;
  restart: string | null;
  mesh: string | null;
  nx: number | null;
  ny: number | null;
  topologyOnly: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    workdir: 'build/su2-run', synthetic: false, mach: 5.5, theta: 10, json: false,
    history: null, restart: null, mesh: null, nx: null, ny: null, topologyOnly: false,
  };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--workdir': a.workdir = argv[++i]; break;
      case '--history': a.history = argv[++i]; break;
      case '--restart': a.restart = argv[++i]; break;
      case '--mesh': a.mesh = argv[++i]; break;
      case '--nx': a.nx = Number(argv[++i]); break;
      case '--ny': a.ny = Number(argv[++i]); break;
      case '--topology-only': a.topologyOnly = true; break;
      case '--synthetic': a.synthetic = true; break;
      case '--mach': a.mach = Number(argv[++i]); break;
      case '--theta': a.theta = Number(argv[++i]); break;
      case '--json': a.json = true; break;
    }
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
const say = (s = '') => { if (!args.json) console.log(s); };

interface VerifiedTopology {
  nx: number;
  ny: number;
  nPoints: number;
  maxCoordinateError: number;
  checkedQuads: number;
}

/** Parse and verify the structured point/cell ordering written to the SU2 mesh. */
function verifyMeshTopology(meshText: string, restart: ReturnType<typeof parseRestartCsv>): VerifiedTopology {
  const lines = meshText.split(/\r?\n/).map((line) => line.trim());
  const section = (key: 'NPOIN' | 'NELEM') => {
    const index = lines.findIndex((line) => new RegExp(`^${key}\\s*=`).test(line));
    if (index < 0) throw new Error(`mesh has no ${key} section`);
    const count = Number(lines[index].split('=')[1].trim());
    if (!Number.isInteger(count) || count < 1) throw new Error(`mesh ${key} count is invalid`);
    return { index, count };
  };
  const pointSection = section('NPOIN');
  const meshPoints = lines.slice(pointSection.index + 1, pointSection.index + 1 + pointSection.count).map((line, i) => {
    const cells = line.split(/\s+/).map(Number);
    if (cells.length < 2 || !Number.isFinite(cells[0]) || !Number.isFinite(cells[1])) {
      throw new Error(`mesh point ${i} is malformed`);
    }
    return [cells[0], cells[1]] as const;
  });
  if (meshPoints.length !== pointSection.count) throw new Error('mesh NPOIN rows are truncated');
  if (restart.nPoints !== pointSection.count) {
    throw new Error(`restart declares ${restart.nPoints} points but mesh declares ${pointSection.count}`);
  }

  const elementSection = section('NELEM');
  if (elementSection.count < 1) throw new Error('mesh has no volume elements');
  const first = lines[elementSection.index + 1]?.split(/\s+/).map(Number) ?? [];
  if (first.length < 5 || first[0] !== 9) throw new Error('structured wedge mesh must use four-node SU2 quadrilaterals');
  const nx = first[4] - first[1] - 1;
  if (!Number.isInteger(nx) || nx < 1 || elementSection.count % nx !== 0) {
    throw new Error('cannot infer structured nx from the first quadrilateral');
  }
  const ny = elementSection.count / nx;
  if (args.nx !== null && args.nx !== nx) throw new Error(`--nx=${args.nx} disagrees with mesh topology nx=${nx}`);
  if (args.ny !== null && args.ny !== ny) throw new Error(`--ny=${args.ny} disagrees with mesh topology ny=${ny}`);
  if ((nx + 1) * (ny + 1) !== pointSection.count) {
    throw new Error(`mesh dimensions ${nx}×${ny} imply ${(nx + 1) * (ny + 1)} points, got ${pointSection.count}`);
  }

  for (let cell = 0; cell < elementSection.count; cell++) {
    const tokens = lines[elementSection.index + 1 + cell]?.split(/\s+/).map(Number) ?? [];
    const i = cell % nx;
    const j = Math.floor(cell / nx);
    const n0 = i + j * (nx + 1);
    const expected = [9, n0, n0 + 1, n0 + nx + 2, n0 + nx + 1];
    if (tokens.length < expected.length || expected.some((id, k) => tokens[k] !== id)) {
      throw new Error(`mesh element ${cell} violates row-major structured quad topology`);
    }
  }

  const x = restart.byName.get('x')?.values;
  const y = restart.byName.get('y')?.values;
  if (!x || !y) throw new Error('restart has no x/y coordinate fields');
  let maxCoordinateError = 0;
  for (let k = 0; k < pointSection.count; k++) {
    const error = Math.max(Math.abs(x[k] - meshPoints[k][0]), Math.abs(y[k] - meshPoints[k][1]));
    maxCoordinateError = Math.max(maxCoordinateError, error);
    const tolerance = 1e-12 * Math.max(1, Math.abs(meshPoints[k][0]), Math.abs(meshPoints[k][1]));
    if (error > tolerance) throw new Error(`restart point ${k} does not match mesh point ${k} (coordinate error ${error})`);
  }
  return { nx, ny, nPoints: pointSection.count, maxCoordinateError, checkedQuads: elementSection.count };
}

say('────────────────────────────────────────────────────────');
say(' AeroForge · SU2 result check');
if (args.synthetic) {
  say(' MODE: SYNTHETIC FIXTURES — this is not a run.');
  say(' The numbers below come from hand-written files. Nothing here verifies SU2.');
}
say('────────────────────────────────────────────────────────');

// Default names are what SU2 writes. --history/--restart exist so the synthetic
// fixtures can keep their loud .synthetic.csv names instead of being renamed to
// look like real output.
const histPath = args.history ?? join(args.workdir, 'history.csv');
const restPath = args.restart ?? join(args.workdir, 'restart.csv');
const meshPath = args.mesh ? (isAbsolute(args.mesh) ? args.mesh : join(args.workdir, args.mesh)) : join(args.workdir, 'wedge.su2');

if (!args.synthetic) {
  for (const p of [histPath, restPath, meshPath]) {
    if (!existsSync(p)) {
      console.error(`MISSING ${p}`);
      console.error('If the run has not happened yet, that is expected: see docs/phase-5-integration.md §3.');
      process.exit(2);
    }
  }
}

// ── Convergence ──────────────────────────────────────────────────────────────
/**
 * Run a parser and turn a throw into a readable failure.
 *
 * The parsers throw with specific messages ("field Pressure is empty", "row 2
 * has 3 cells"). Letting them escape as an unhandled exception buries that
 * message under a stack trace, which is exactly what someone debugging a real
 * run does not need.
 */
function parseOrDie<T>(what: string, path: string, fn: (text: string) => T): T {
  try {
    return fn(readFileSync(path, 'utf8'));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`FAIL  could not parse ${what} (${path})`);
    console.error(`      ${msg}`);
    process.exit(1);
  }
}

const hist = parseOrDie('history.csv', histPath, parseHistoryCsv);
// convergenceSummary throws on a history too short to judge. That is a
// legitimate parse-stage failure, not a crash, so it gets the same treatment:
// a readable message and exit 1, never a stack trace.
const conv = (() => {
  try {
    return convergenceSummary(hist);
  } catch (e) {
    console.error(`FAIL  history.csv cannot be summarised (${histPath})`);
    console.error(`      ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
})();
say('Convergence');
say(`  final iteration      ${conv.finalIter}`);
say(`  final rms[Rho]       ${conv.finalLog10Residual.toFixed(3)}  (log10)`);
say(`  decades dropped      ${conv.decadesDropped.toFixed(2)}`);
say(`  still decreasing     ${conv.stillDecreasing ? 'yes' : 'NO — plateau or limit cycle'}`);
if (conv.decadesDropped < 1) {
  say('  WARNING: less than one decade of convergence. A residual that has not fallen');
  say('  by an order of magnitude says almost nothing about the solution.');
}

// ── Restart ──────────────────────────────────────────────────────────────────
const rest = parseOrDie('restart.csv', restPath, parseRestartCsv);
say('');
say(`Restart: ${rest.nPoints} points, ${rest.fields.length} fields`);

let topology: VerifiedTopology | null = null;
let shock: ReturnType<typeof extractStructuredShock> | null = null;
if (!args.synthetic) {
  try {
    topology = verifyMeshTopology(readFileSync(meshPath, 'utf8'), rest);
    if (!args.topologyOnly) shock = extractStructuredShock(rest, topology.nx, topology.ny);
    say(`Topology: ${topology.nx}×${topology.ny} structured quads; ${topology.checkedQuads} connectivity rows verified`);
    say(`  restart point order matches mesh, max coordinate difference ${topology.maxCoordinateError.toExponential(3)} m`);
    if (shock) say(`Shock: ${shock.validSamples} samples, beta ${shock.betaDeg.toFixed(4)}°, p2/p1 ${shock.pressureRatio.toFixed(4)}`);
    else if (args.topologyOnly) say('Physics extraction skipped by --topology-only (not a physics verdict).');
  } catch (e) {
    console.error(`FAIL  restart topology or shock extraction: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

const missing = missingEulerFields(rest);
if (missing.length > 0) {
  console.error(`FAIL  restart is missing required Euler fields: ${missing.join(', ')}`);
  process.exit(1);
}

// ── Field consistency ────────────────────────────────────────────────────────
//
// If SU2 wrote a Pressure column, the pressure recovered from the conservative
// state must agree with it. A disagreement means the restart was written with a
// different gamma, or the columns are not in the order assumed.
const rho = rest.byName.get('Density')!.values;
const mx = rest.byName.get('Momentum_x')!.values;
const my = rest.byName.get('Momentum_y')!.values;
const e = rest.byName.get('Energy')!.values;

// A non-positive written pressure means the run diverged, not that there is
// nothing to check. Skipping it here would let a diverged state through: the
// Mach calculation below returns Infinity or NaN for p <= 0 and the script
// would still exit 0 calling itself "internally consistent".
const badPressure = nonPositivePressure(rest);
if (badPressure.length > 0) {
  const shown = badPressure.slice(0, 5).join(', ');
  const more = badPressure.length > 5 ? ` (+${badPressure.length - 5} more)` : '';
  console.error(`FAIL  ${badPressure.length} point(s) with non-positive written Pressure: ${shown}${more}`);
  console.error('      A non-positive pressure is a diverged or malformed state; Mach and the');
  console.error('      shock extraction are undefined on it. Re-run with a lower CFL_NUMBER.');
  process.exit(1);
}

let worstP = 0;
for (let i = 0; i < rest.nPoints; i++) {
  const p = pressureFromConservative(rho[i], mx[i], my[i], e[i]);
  const written = rest.byName.get('Pressure')?.values[i];
  if (written !== undefined) {
    // Guard the divisor before dividing: a NaN or zero written value would
    // poison worstP into NaN and every comparison against it would be false.
    if (!(written > 0)) {
      console.error(`FAIL  written Pressure at point ${i} is not positive (${written})`);
      process.exit(1);
    }
    worstP = Math.max(worstP, Math.abs(p - written) / written);
  }
}

// The recovered pressure must itself be physical. A NaN here propagates into
// Mach and into the summary without ever tripping a > comparison.
for (let i = 0; i < rest.nPoints; i++) {
  const p = pressureFromConservative(rho[i], mx[i], my[i], e[i]);
  if (!Number.isFinite(p) || p <= 0) {
    console.error(`FAIL  pressure recovered from the conservative state at point ${i} is ${p}`);
    process.exit(1);
  }
}
say('');
say('Consistency');
if (rest.byName.has('Pressure')) {
  say(`  pressure from (rho, rhoU, rhoV, E) vs written Pressure: worst relative ${worstP.toExponential(2)}`);
  if (worstP > 1e-3) {
    console.error('  FAIL  the two disagree by more than 0.1%; the restart is not a single consistent state');
    process.exit(1);
  }
} else {
  say('  no Pressure column written; nothing to cross-check (not an error)');
}

for (let i = 0; i < rest.nPoints; i++) {
  if (rho[i] <= 0) {
    console.error(`  FAIL  non-positive density at point ${i}`);
    process.exit(1);
  }
}

// ── Exact wedge comparison ───────────────────────────────────────────────────
let physics: { exactBetaDeg: number; betaErrorPercent: number; exactPressureRatio: number; pressureRatioErrorPercent: number; betaPass: boolean; pressureRatioPass: boolean } | null = null;
say('');
say('Physics');
if (args.topologyOnly) {
  say('  skipped: this is a topology/convergence check, not a wedge physics verdict.');
} else {
  const thetaMax = thetaMaxDeg(args.mach);
  say(`  freestream Mach        ${args.mach}`);
  say(`  wedge angle            ${args.theta}°`);
  say(`  detachment angle       ${thetaMax.toFixed(2)}°`);
  if (args.theta >= thetaMax) {
    say('  Detached wedge: no attached oblique-shock answer exists.');
  } else if (shock) {
    const exact = obliqueShock(args.mach, args.theta);
    if (!exact.attached) throw new Error('theory says detached but theta < thetaMax - inconsistent');
    const betaErrorPercent = (100 * (shock.betaDeg - exact.betaDeg)) / exact.betaDeg;
    const pressureRatioErrorPercent = (100 * (shock.pressureRatio - exact.pressureRatio)) / exact.pressureRatio;
    physics = {
      exactBetaDeg: exact.betaDeg,
      betaErrorPercent,
      exactPressureRatio: exact.pressureRatio,
      pressureRatioErrorPercent,
      betaPass: Math.abs(betaErrorPercent) < 2,
      pressureRatioPass: Math.abs(pressureRatioErrorPercent) < 2,
    };
    say(`  exact beta (θ–β–M)     ${exact.betaDeg.toFixed(4)}°`);
    say(`  extracted beta         ${shock.betaDeg.toFixed(4)}° (${betaErrorPercent >= 0 ? '+' : ''}${betaErrorPercent.toFixed(3)}%)`);
    say(`  exact p2/p1             ${exact.pressureRatio.toFixed(4)}`);
    say(`  extracted p2/p1         ${shock.pressureRatio.toFixed(4)} (${pressureRatioErrorPercent >= 0 ? '+' : ''}${pressureRatioErrorPercent.toFixed(3)}%)`);
    say(`  2% criteria             beta ${physics.betaPass ? 'PASS' : 'FAIL'}, pressure ratio ${physics.pressureRatioPass ? 'PASS' : 'FAIL'}`);
  }
}

const report = {
  workdir: args.workdir,
  synthetic: args.synthetic,
  topologyOnly: args.topologyOnly,
  mach: args.mach,
  thetaDeg: args.theta,
  convergence: conv,
  topology,
  shock,
  physics,
  restart: { nPoints: rest.nPoints, fields: rest.fields.map((f) => f.name) },
  pressureCrossCheckWorst: rest.byName.has('Pressure') ? worstP : null,
};

if (args.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const out = join(args.workdir, 'su2-check.json');
  writeFileSync(out, JSON.stringify(report, null, 2));
  say('');
  say(`Report written to ${out}`);
}

say('────────────────────────────────────────────────────────');
if (args.synthetic) {
  say('RESULT: PARSER OK — no SU2 run has been verified by this output.');
  process.exit(0);
}
const failures: string[] = [];
if (conv.finalLog10Residual > -8) failures.push(`final density residual ${conv.finalLog10Residual} is above -8`);
if (!topology) failures.push('mesh/restart topology was not verified');
if (!args.topologyOnly) {
  if (!physics) failures.push('no attached-shock theory comparison was available');
  else {
    if (!physics.betaPass) failures.push(`shock-angle error ${physics.betaErrorPercent.toFixed(3)}% exceeds 2%`);
    if (!physics.pressureRatioPass) failures.push(`pressure-ratio error ${physics.pressureRatioErrorPercent.toFixed(3)}% exceeds 2%`);
  }
}
if (failures.length) {
  for (const failure of failures) console.error(`FAIL  ${failure}`);
  say('RESULT: REAL SU2 RUN FAILED THE ACCEPTANCE GATE.');
  process.exit(1);
}
if (args.topologyOnly) say('RESULT: REAL SU2 OUTPUT PARSED AND TOPOLOGY VERIFIED; PHYSICS NOT GRADED.');
else say('RESULT: REAL SU2 RUN VERIFIED — convergence, restart topology, shock angle and pressure ratio passed.');
