// Parser tests against SYNTHETIC fixtures.
//
// fixtures/su2/README.md is explicit that these were hand-written to the
// documented format, not produced by SU2. The actual SU2 wedge run and its
// topology/physics grade are recorded in docs/phase-5-real-wedge-run.md. Set
// SU2_REAL_WORKDIR (wedge), SU2_INLET_REAL_WORKDIR (120×60 cosine),
// SU2_INLET_UNIFORM_REAL_WORKDIR (120×60 uniform-j), or
// SU2_INLET_REFINED_REAL_WORKDIR (180×90 cosine) enables opt-in tests; default
// CI stays independent of an SU2 installation.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_INLET } from './inlet';
import { rampPolyline } from './inletMesh';
import { rampChain } from './obliqueShock';
import {
  convergenceSummary,
  nonPositivePressure,
  machFromConservative,
  missingEulerFields,
  parseHistoryCsv,
  parseRestartCsv,
  pressureFromConservative,
  extractStructuredShock,
  extractInletRampShocks,
  residual,
} from './su2Results';

const HISTORY = readFileSync('fixtures/su2/history.synthetic.csv', 'utf8');
const RESTART = readFileSync('fixtures/su2/restart.synthetic.csv', 'utf8');

describe('history.csv', () => {
  it('parses the space-padded, quoted header SU2 writes', () => {
    const h = parseHistoryCsv(HISTORY);
    expect(h.columns.map((c) => c.name)).toEqual(['Inner_Iter', 'rms[Rho]', 'rms[RhoU]', 'rms[RhoV]', 'rms[RhoE]']);
    expect(h.nRows).toBe(7);
  });

  it('keeps every row', () => {
    const h = parseHistoryCsv(HISTORY);
    expect(h.columns[0].values).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(residual(h, 'rms[Rho]')).toHaveLength(7);
  });

  it('reports a falling residual as still decreasing', () => {
    const s = convergenceSummary(parseHistoryCsv(HISTORY));
    expect(s.finalIter).toBe(7);
    expect(s.stillDecreasing).toBe(true);
    // -2.30103 to -7.10103 is 4.8 decades. The values are already log10.
    expect(s.decadesDropped).toBeCloseTo(4.8, 6);
    expect(s.initialLog10Residual).toBeCloseTo(-2.30103, 6);
    expect(s.finalLog10Residual).toBeCloseTo(-7.10103, 6);
  });

  it('reports the inner iteration, not SU2 time iteration zero', () => {
    const actualShape = [
      '"Time_Iter","Outer_Iter","Inner_Iter", "rms[Rho]"',
      '0, 0, 1, -1.0',
      '0, 0, 2, -2.0',
      '0, 0, 3, -3.0',
    ].join('\n');
    expect(convergenceSummary(parseHistoryCsv(actualShape)).finalIter).toBe(3);
  });

  it('does not take a second logarithm', () => {
    // Regression: the first version did log10(log10(r)) and produced 0 decades
    // for a residual that had fallen 4.8. Anything near 0 here means the bug is back.
    const s = convergenceSummary(parseHistoryCsv(HISTORY));
    expect(s.decadesDropped).not.toBeCloseTo(0, 1);
  });

  it('catches a limit cycle that a small residual would hide', () => {
    // Phase 1's finding: a second-order scheme can bounce around 1e-1 forever.
    // A flat tail must not be reported as converged just because the value is small.
    const flat = [
      '"Inner_Iter",  "rms[Rho]"',
      '1, -2.000000e+00',
      '2, -3.000000e+00',
      '3, -3.102000e+00',
      '4, -3.100000e+00',
    ].join('\n');
    const s = convergenceSummary(parseHistoryCsv(flat));
    // The last step went UP by 0.002 decades and the value is still small;
    // that combination is a limit cycle, not convergence.
    expect(s.stillDecreasing).toBe(false);
  });

  it('refuses a file with no iteration column', () => {
    expect(() => parseHistoryCsv('"a","b"\n1,2')).toThrow(/iteration column/);
  });

  it('refuses a ragged row rather than parsing part of it', () => {
    const bad = '"Inner_Iter",  "rms[Rho]"\n1, -2.0\n2, -3.0, -9.9';
    expect(() => parseHistoryCsv(bad)).toThrow(/has 3 cells/);
  });

  it('refuses a non-numeric cell', () => {
    expect(() => parseHistoryCsv('"Inner_Iter",  "rms[Rho]"\n1, nan?')).toThrow(/not a finite number/);
  });

  it('refuses an empty file', () => {
    expect(() => parseHistoryCsv('')).toThrow(/empty/);
  });

  it('refuses an interior blank cell instead of reading it as zero', () => {
    // Number('') === 0, so without an explicit check a missing residual would
    // parse as a perfectly converged zero.
    const mid = ['"Inner_Iter",  "rms[Rho]",  "rms[RhoU]"', '1, -2.0, -2.1', '2, , -2.2'].join('\n');
    expect(() => parseHistoryCsv(mid)).toThrow(/column "rms\[Rho\]" is empty/);
  });

  it('refuses a truncated final row, by the ragged-row check', () => {
    // A trailing blank collapses in splitPaddedRow, so this is caught one guard
    // earlier. Asserted separately so the two rejection paths stay distinct.
    const tail = ['"Inner_Iter",  "rms[Rho]"', '1, -2.0', '2, '].join('\n');
    expect(() => parseHistoryCsv(tail)).toThrow(/has 1 cells/);
  });
});

describe('restart.csv', () => {
  it('parses the header and drops PointID from the field list', () => {
    const r = parseRestartCsv(RESTART);
    expect(r.nPoints).toBe(4);
    expect(r.fields.map((f) => f.name)).toEqual([
      'x', 'y', 'Density', 'Momentum_x', 'Momentum_y', 'Energy', 'Pressure',
    ]);
  });

  it('stores values as Float64Array for plotting', () => {
    const r = parseRestartCsv(RESTART);
    expect(r.byName.get('x')!.values).toBeInstanceOf(Float64Array);
    expect(Array.from(r.byName.get('x')!.values)).toEqual([0, 0.025, 0.05, 0.075]);
  });

  it('finds every field an Euler restart needs', () => {
    expect(missingEulerFields(parseRestartCsv(RESTART))).toEqual([]);
  });

  it('reports ALL missing fields at once', () => {
    const partial = '"PointID","x","y"\n0, 0, 0\n1, 1, 1';
    expect(missingEulerFields(parseRestartCsv(partial))).toEqual(['Density', 'Momentum_x', 'Momentum_y', 'Energy']);
  });

  it('refuses a file that is not in point order', () => {
    const shuffled = '"PointID","x","y"\n0, 0, 0\n2, 1, 1';
    expect(() => parseRestartCsv(shuffled)).toThrow(/not in point order/);
  });

  it('refuses a header without PointID', () => {
    expect(() => parseRestartCsv('"x","y"\n0, 0')).toThrow(/first column must be "PointID"/);
  });

  it('refuses a restart with no data rows', () => {
    expect(() => parseRestartCsv('"PointID","x"')).toThrow(/at least one row/);
  });

  it('refuses a blank cell instead of reading it as zero', () => {
    // Number('') === 0, so without an explicit check a missing Pressure value
    // parses as a valid zero and the consistency check skips it. That lets a
    // malformed restart exit 0 claiming to be internally consistent.
    const blank = '"PointID","x","y"\n0, 0, ';
    expect(() => parseRestartCsv(blank)).toThrow(/field "y" is empty/);
  });
});

describe('non-positive pressure', () => {
  it('finds no fault in the synthetic fixture', () => {
    expect(nonPositivePressure(parseRestartCsv(RESTART))).toEqual([]);
  });

  it('reports the indices of a diverged state', () => {
    const diverged = [
      '"PointID","x","y","Density","Momentum_x","Momentum_y","Energy","Pressure"',
      '0, 0, 0, 0.42, 4.2, 0, 23.675, 1.0',
      '1, 1, 0, 0.42, 4.2, 0, 23.675, 0.0',
      '2, 2, 0, 0.42, 4.2, 0, 23.675, -3.0',
    ].join('\n');
    expect(nonPositivePressure(parseRestartCsv(diverged))).toEqual([1, 2]);
  });

  it('is empty when no Pressure column was written', () => {
    const noP = '"PointID","x","y"\n0, 0, 0';
    expect(nonPositivePressure(parseRestartCsv(noP))).toEqual([]);
  });

  it('catches NaN, which a bare "not > 0" comparison would miss', () => {
    // NaN > 0 is false, so a NaN pressure is reported. A check written as
    // `p <= 0` would let it through, and then Mach would be NaN.
    expect(Number.isNaN(Number('nan'))).toBe(true);
    const bad = '"PointID","x","y","Pressure"\n0, 0, 0, nan';
    expect(() => parseRestartCsv(bad)).toThrow(/not a finite number/);
  });
});

describe('structured restart shock extraction', () => {
  it('recovers the angle and plateau ratio from row-major nodal data', () => {
    const nx = 100;
    const ny = 100;
    const n = (nx + 1) * (ny + 1);
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const density = new Float64Array(n).fill(1);
    const momentumX = new Float64Array(n);
    const momentumY = new Float64Array(n);
    const energy = new Float64Array(n);
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        x[k] = i / nx;
        y[k] = j / ny;
        const p = y[k] <= 0.5 * x[k] ? 3 : 1;
        energy[k] = p / 0.4;
      }
    }
    const fields = [
      { name: 'x', values: x }, { name: 'y', values: y },
      { name: 'Density', values: density }, { name: 'Momentum_x', values: momentumX },
      { name: 'Momentum_y', values: momentumY }, { name: 'Energy', values: energy },
    ];
    const restart = { nPoints: n, fields, byName: new Map(fields.map((field) => [field.name, field])) };
    const shock = extractStructuredShock(restart, nx, ny);
    expect(shock.validSamples).toBeGreaterThan(50);
    expect(shock.betaDeg).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI, 0);
    expect(shock.pressureRatio).toBeCloseTo(3, 10);
  });
});

describe('two-ramp inlet shock extraction', () => {
  it('separates both synthetic ramp waves and recovers their analytic metrics', () => {
    const nx = 120;
    const ny = 60;
    const n = (nx + 1) * (ny + 1);
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const density = new Float64Array(n).fill(1);
    const momentumX = new Float64Array(n);
    const momentumY = new Float64Array(n);
    const energy = new Float64Array(n);
    const corners = rampPolyline(DEFAULT_INLET.rampAnglesDeg, DEFAULT_INLET.rampLengthsM).points;
    const chain = rampChain(DEFAULT_INLET.mach, DEFAULT_INLET.rampAnglesDeg);
    const cowlLipX = DEFAULT_INLET.rampLengthsM[0] * 1.35;
    // Offset the synthetic shock rays from exact theory so the extractor test
    // proves it measures the field rather than snapping to the reference angle.
    const beta1 = ((chain.steps[0].shock.betaDeg + 3) * Math.PI) / 180;
    const beta2 = ((DEFAULT_INLET.rampAnglesDeg[0] + chain.steps[1].shock.betaDeg - 2) * Math.PI) / 180;

    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        const xx = -0.6 + (5.1 * i) / nx;
        const yy = (0.62 * j) / ny;
        x[k] = xx;
        y[k] = yy;
        let p = 1;
        if (xx > 0 && xx < corners[1].x && yy < Math.tan(beta1) * xx) {
          p *= chain.steps[0].shock.pressureRatio;
        }
        if (xx > corners[1].x && xx < cowlLipX && yy < corners[1].y + Math.tan(beta2) * (xx - corners[1].x)) {
          p *= chain.steps[1].shock.pressureRatio;
        }
        energy[k] = p / 0.4;
      }
    }
    const fields = [
      { name: 'x', values: x }, { name: 'y', values: y },
      { name: 'Density', values: density }, { name: 'Momentum_x', values: momentumX },
      { name: 'Momentum_y', values: momentumY }, { name: 'Energy', values: energy },
    ];
    const restart = { nPoints: n, fields, byName: new Map(fields.map((field) => [field.name, field])) };
    const shocks = extractInletRampShocks(restart, nx, ny);
    expect(shocks).toHaveLength(2);
    expect(shocks[0].betaDeg).toBeCloseTo(shocks[0].referenceBetaDeg + 3, 0);
    expect(shocks[0].pressureRatio).toBeCloseTo(shocks[0].referencePressureRatio, 8);
    expect(shocks[1].betaDeg).toBeCloseTo(shocks[1].referenceBetaDeg - 2, 0);
    expect(shocks[1].pressureRatio).toBeCloseTo(shocks[1].referencePressureRatio, 8);
    expect(shocks.every((shock) => shock.validSamples >= 5)).toBe(true);
  });
});

describe('conservative-state recovery', () => {
  // The synthetic fixture is uniform freestream at Mach 5.5, gamma 1.4.
  const rho = 0.42;
  const speed = 5.5 * Math.sqrt(1.4 * 1.0 / 0.42); // a = sqrt(gamma p / rho)
  const mx = rho * speed;

  it('recovers the pressure it was built from', () => {
    const energy = 1.0 / 0.4 + 0.5 * rho * speed * speed;
    expect(pressureFromConservative(rho, mx, 0, energy)).toBeCloseTo(1.0, 12);
  });

  it('recovers the Mach number it was built from', () => {
    const p = 1.0;
    expect(machFromConservative(rho, mx, 0, p)).toBeCloseTo(5.5, 12);
  });

  it('is exactly the seeded values in the fixture', () => {
    // The fixture was seeded with M=5.5, p=1, gamma=1.4, rho=0.42. If the
    // fixture and these helpers disagree, one of them is wrong.
    const r = parseRestartCsv(RESTART);
    const p = r.byName.get('Pressure')!.values[0];
    const m = machFromConservative(
      r.byName.get('Density')!.values[0],
      r.byName.get('Momentum_x')!.values[0],
      r.byName.get('Momentum_y')!.values[0],
      p,
    );
    expect(p).toBeCloseTo(1.0, 9);
    expect(m).toBeCloseTo(5.5, 6);
  });

  it('agrees with the Energy column, so the two paths corroborate', () => {
    // p from (Density, Momentum_x, Energy) must equal the written Pressure.
    const r = parseRestartCsv(RESTART);
    const p = pressureFromConservative(
      r.byName.get('Density')!.values[0],
      r.byName.get('Momentum_x')!.values[0],
      r.byName.get('Momentum_y')!.values[0],
      r.byName.get('Energy')!.values[0],
    );
    // Tolerance is set by the FIXTURE's printed precision (16 significant
    // digits), not by the formula. Requiring 1e-9 here would fail on correctly
    // rounded input and invite someone to loosen the wrong thing later.
    expect(p).toBeCloseTo(r.byName.get('Pressure')!.values[0], 6);
  });
});

describe('real SU2 run outputs', () => {
  const realWorkdir = process.env.SU2_REAL_WORKDIR;
  const inletWorkdir = process.env.SU2_INLET_REAL_WORKDIR;
  const uniformInletWorkdir = process.env.SU2_INLET_UNIFORM_REAL_WORKDIR;
  const refinedInletWorkdir = process.env.SU2_INLET_REFINED_REAL_WORKDIR;
  it.skipIf(!realWorkdir)('parses and extracts the actual history.csv and restart.csv', () => {
    const history = parseHistoryCsv(readFileSync(`${realWorkdir}/history.csv`, 'utf8'));
    const restart = parseRestartCsv(readFileSync(`${realWorkdir}/restart.csv`, 'utf8'));
    expect(convergenceSummary(history).finalIter).toBeGreaterThan(0);
    expect(missingEulerFields(restart)).toEqual([]);
    const shock = extractStructuredShock(restart, 200, 100);
    expect(shock.validSamples).toBeGreaterThan(50);
    expect(shock.betaDeg).toBeGreaterThan(18);
    expect(shock.betaDeg).toBeLessThan(19);
  });

  it.skipIf(!inletWorkdir)('parses the actual first-order Phase 2 inlet run without a wedge physics grade', () => {
    const history = parseHistoryCsv(readFileSync(`${inletWorkdir}/history.csv`, 'utf8'));
    const restart = parseRestartCsv(readFileSync(`${inletWorkdir}/restart.csv`, 'utf8'));
    const convergence = convergenceSummary(history);
    expect(convergence.finalIter).toBe(7420);
    expect(convergence.finalLog10Residual).toBeLessThanOrEqual(-8);
    expect(missingEulerFields(restart)).toEqual([]);
    expect(restart.nPoints).toBe(7381);
    const rampMetrics = extractInletRampShocks(restart, 120, 60);
    expect(rampMetrics.map((metric) => metric.rampIndex)).toEqual([0, 1]);
    expect(rampMetrics.every((metric) => metric.validSamples >= 5)).toBe(true);
    expect(rampMetrics[0].betaDeg).toBeCloseTo(16.4946, 3);
    expect(rampMetrics[0].pressureRatio).toBeCloseTo(2.2736, 3);
    expect(rampMetrics[1].betaDeg).toBeCloseTo(17.4840, 3);
    expect(rampMetrics[1].pressureRatio).toBeCloseTo(1.6905, 3);
    expect(rampMetrics.every((metric) => Math.abs(metric.betaErrorPercent) > 2)).toBe(true);
    expect(rampMetrics.every((metric) => Math.abs(metric.pressureRatioErrorPercent) > 2)).toBe(true);
  });

  it.skipIf(!uniformInletWorkdir)('parses the converged 120×60 uniform-j inlet diagnostic without grading its physics', () => {
    const history = parseHistoryCsv(readFileSync(`${uniformInletWorkdir}/history.csv`, 'utf8'));
    const restart = parseRestartCsv(readFileSync(`${uniformInletWorkdir}/restart.csv`, 'utf8'));
    const convergence = convergenceSummary(history);
    expect(convergence.finalIter).toBe(884);
    expect(convergence.finalLog10Residual).toBeLessThanOrEqual(-8);
    expect(restart.nPoints).toBe(7381);
    expect(missingEulerFields(restart)).toEqual([]);
    const rampMetrics = extractInletRampShocks(restart, 120, 60);
    expect(rampMetrics[0].betaDeg).toBeCloseTo(16.4710, 3);
    expect(rampMetrics[0].pressureRatio).toBeCloseTo(2.1469, 3);
    expect(rampMetrics[1].betaDeg).toBeCloseTo(17.7004, 3);
    expect(rampMetrics[1].pressureRatio).toBeCloseTo(1.6308, 3);
    expect(rampMetrics.every((metric) => Math.abs(metric.betaErrorPercent) > 2)).toBe(true);
    expect(rampMetrics.every((metric) => Math.abs(metric.pressureRatioErrorPercent) > 2)).toBe(true);
  });

  it.skipIf(!refinedInletWorkdir)('parses the converged 180×90 inlet refinement without grading its physics', () => {
    const history = parseHistoryCsv(readFileSync(`${refinedInletWorkdir}/history.csv`, 'utf8'));
    const restart = parseRestartCsv(readFileSync(`${refinedInletWorkdir}/restart.csv`, 'utf8'));
    const convergence = convergenceSummary(history);
    expect(convergence.finalIter).toBe(2939);
    expect(convergence.finalLog10Residual).toBeLessThanOrEqual(-8);
    expect(restart.nPoints).toBe(16471);
    expect(missingEulerFields(restart)).toEqual([]);
    const rampMetrics = extractInletRampShocks(restart, 180, 90);
    expect(rampMetrics[0].betaDeg).toBeCloseTo(16.4082, 3);
    expect(rampMetrics[0].pressureRatio).toBeCloseTo(2.2122, 3);
    expect(rampMetrics[1].betaDeg).toBeCloseTo(17.3538, 3);
    expect(rampMetrics[1].pressureRatio).toBeCloseTo(1.6170, 3);
  });
});
