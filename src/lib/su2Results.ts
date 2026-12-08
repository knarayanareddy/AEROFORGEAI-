// Parsers for the files a real SU2 v8.6.0 run produces.
//
// Every format detail below was read out of the v8.6.0 source at
// codeload.github.com/su2code/SU2 (tag v8.6.0), not from memory. The
// provenance of each rule is cited inline so a future reader can re-check it
// rather than trusting this comment.
//
// WHY THIS FILE EXISTS SEPARATELY FROM su2Case.ts
// su2Case.ts writes inputs. This reads outputs. Keeping them apart means the
// SU2 run itself can be performed by any means (CI container, laptop, cluster)
// and only the artefacts need to come back here.

import { DEFAULT_INLET, type InletDesign } from './inlet';
import { rampPolyline } from './inletMesh';
import { rampChain } from './obliqueShock';

// ── history.csv ─────────────────────────────────────────────────────────────
//
// Format facts from the source:
//   - Extension: CConfig::GetHistory_FileName() appends ".csv" unless
//     TABULAR_FORMAT is TECPLOT (Common/include/CConfig.hpp, ~line 6032).
//   - Default CONV_FILENAME is "history" (Common/src/CConfig.cpp:2418), so the
//     file is "history.csv".
//   - Delimiter is "," (SU2_CFD/src/output/COutput.cpp:92, historySep = ",").
//   - Fields are WHITESPACE PADDED and the header quotes each name:
//     CTablePrinter::PrintHeader writes '"' + fieldName + '"' padded to the
//     column width (COutput.cpp:1167, printing_toolbox.hpp:145).
//   - So the header is NOT a plain CSV header. ' "Iter",     "rms[Rho]",...'
//     must be stripped and whitespace-collapsed before splitting.
//   - Precision comes from OUTPUT_PRECISION (default 6 for history).
//   - THE RESIDUALS ARE LOG10, NOT RAW. HISTORY_OUTPUT= (ITER, RMS_RES) writes
//     the base-10 logarithm of each RMS residual (CFlowCompOutput.cpp uses
//     HistoryFieldType::RESIDUAL, which COutput logs before printing). A value
//     of -7.1 means 10^-7.1, not -7.1. Reading these as magnitudes is the
//     single easiest mistake to make with this file, and it produces a
//     decades-dropped figure that is nonsense while looking plausible.

/** A column of the convergence history, keyed by its human-readable name. */
export interface HistoryColumn {
  /** Header text with quotes and padding removed, e.g. `rms[Rho]`. */
  name: string;
  /** Every value in file order. */
  values: number[];
}

export interface History {
  columns: HistoryColumn[];
  nRows: number;
}

/**
 * Parse `history.csv`.
 *
 * Throws rather than returning a partial result: a silently truncated history
 * would make a diverged run look converged over the rows that did parse.
 */
export function parseHistoryCsv(text: string): History {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new Error('history: file is empty');

  // Strip surrounding quotes and padding from each header cell.
  const names = splitPaddedRow(lines[0]).map((n) => n.replace(/^"|"$/g, ''));
  if (names.length === 0) throw new Error('history: header has no columns');
  if (!names.includes('Inner_Iter') && !names.includes('Outer_Iter') && !names.includes('Time_Iter')) {
    throw new Error(
      `history: no iteration column found in header (${names.slice(0, 4).join(', ')}…). ` +
        'HISTORY_OUTPUT must include ITER for this reader to locate the run in the file.',
    );
  }

  const columns = names.map((name) => ({ name, values: [] as number[] }));
  for (let li = 1; li < lines.length; li++) {
    const cells = splitPaddedRow(lines[li]);
    if (cells.length !== names.length) {
      throw new Error(`history: row ${li} has ${cells.length} cells, header has ${names.length}`);
    }
    for (let ci = 0; ci < cells.length; ci++) {
      // Same Number('') === 0 trap as the restart parser: a truncated final
      // row would otherwise read as a converged zero residual.
      if (cells[ci] === '') {
        throw new Error(`history: row ${li} column "${names[ci]}" is empty`);
      }
      const v = Number(cells[ci]);
      if (!Number.isFinite(v)) {
        throw new Error(`history: row ${li} column "${names[ci]}" is not a finite number: "${cells[ci]}"`);
      }
      columns[ci].values.push(v);
    }
  }

  return { columns, nRows: lines.length - 1 };
}

/** Split a space-padded row, dropping empty cells from runs of spaces. */
function splitPaddedRow(line: string): string[] {
  return line.split(',').map((c) => c.trim()).filter((c, i, arr) => i < arr.length - 1 || c.length > 0);
}

/** Convenience: the residual column with the given name, or undefined. */
export function residual(history: History, name: string): number[] | undefined {
  return history.columns.find((c) => c.name === name)?.values;
}

/**
 * The final residual and whether it actually fell.
 *
 * `stillDecreasing` exists because Phase 1 learned that a second-order scheme
 * can limit-cycle at ~1e-1 and still report a small residual. A run whose last
 * residual is small but flat is not converged; it is stuck.
 */
export function convergenceSummary(history: History): {
  finalIter: number;
  /** Log10 of the final residual, exactly as SU2 writes it. */
  finalLog10Residual: number;
  /** Log10 of the first residual. */
  initialLog10Residual: number;
  /** initialLog10 − finalLog10. Positive means the residual fell. */
  decadesDropped: number;
  stillDecreasing: boolean;
} {
  // SU2 v8 writes Time_Iter, Outer_Iter, Inner_Iter in that order. The most
  // useful iteration count for a steady direct solve is Inner_Iter; selecting
  // the first suffix match reports zero even when the run completed thousands
  // of iterations.
  const iterCol = ['Inner_Iter', 'Outer_Iter', 'Time_Iter']
    .map((name) => history.columns.find((c) => c.name === name))
    .find((column) => column !== undefined);
  // The primary residual is whichever RMS column appears first; for an Euler
  // solve the order is Rho, RhoU, RhoV, [RhoW,] RhoE (CFlowCompOutput.cpp:104-112).
  const rms = history.columns.find((c) => c.name.startsWith('rms['));
  if (!iterCol || !rms) {
    throw new Error('history: need an iteration column and at least one rms[...] column');
  }
  const vals = rms.values;
  if (vals.length < 3) throw new Error('history: fewer than 3 rows, cannot judge convergence');

  // The column is already log10, so the difference of two values IS the number
  // of decades dropped. No further logarithm.
  const lastLog = vals.at(-1)!;
  const prevLog = vals.at(-2)!;
  const firstLog = vals[0];

  // A residual in log10 space that sits above ~0 is larger than 1, i.e. the
  // solve is diverging; report it rather than pretending the arithmetic works.
  return {
    finalIter: iterCol.values.at(-1)!,
    finalLog10Residual: lastLog,
    initialLog10Residual: firstLog,
    decadesDropped: firstLog - lastLog,
    // Falling by less than 1e-4 decades over the last step is effectively flat.
    // Expressed in log space this is a plain difference, not a ratio.
    stillDecreasing: lastLog < prevLog - 1e-4,
  };
}

// ── restart.csv ─────────────────────────────────────────────────────────────
//
// Format facts from the source:
//   - RESTART_ASCII writes through CSU2FileWriter, whose extension is ".csv"
//     (SU2_CFD/src/output/filewriter/CSU2FileWriter.cpp:30).
//   - The file name is GetFilename("restart", "", iter) → "restart"
//     (COutput.cpp:86, :431), giving "restart.csv". WRT_RESTART_OVERWRITE
//     defaults to true (CConfig.cpp:1274), so there is no iteration suffix.
//   - The header is `"PointID"` then each field name quoted, comma separated
//     with NO space padding on the header: CSU2FileWriter::WriteData builds
//     `"PointID"` + `,"<field>"` per field.
//   - Data rows are `index, VALUE, VALUE` with a space after each delimiter and
//     values in std::scientific with precision 15.
//   - Which fields appear depends on WRT_RESTART_COMPACT. When it is false the
//     full volume output is written; when true, only the COORDINATES, SOLUTION,
//     SENSITIVITY and GRID_VELOCITY groups (COutput.hpp:310).
//   - For a 2D compressible Euler solve non-compact, the order from
//     CFVMOutput::AddCoordinates + CFlowCompOutput::SetVolumeOutputFields is:
//       x, y, Density, Momentum_x, Momentum_y, Energy, Pressure, Temperature,
//       Mach, Pressure_Coefficient, Velocity_x, Velocity_y, ...
//     but the trailing primitive fields depend on what OUTPUT_FILES requested,
//     so this reader locates columns BY NAME and never assumes positions.

export interface RestartField {
  name: string;
  values: Float64Array;
}

export interface Restart {
  nPoints: number;
  fields: RestartField[];
  /** Index → value map, built once; field lookup by name is the common case. */
  byName: Map<string, RestartField>;
}

/**
 * Parse `restart.csv`.
 *
 * PointID is dropped from `fields` because it is an index, not a physical
 * quantity — carrying it as a Float64Array would invite someone to plot it.
 */
export function parseRestartCsv(text: string): Restart {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('restart: need a header and at least one row');

  const header = lines[0].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  if (header[0] !== 'PointID') {
    throw new Error(`restart: first column must be "PointID", got "${header[0]}"`);
  }
  const names = header.slice(1);
  if (names.length === 0) throw new Error('restart: header declares no fields');

  const nPoints = lines.length - 1;
  const cols = names.map(() => new Float64Array(nPoints));

  for (let ri = 0; ri < nPoints; ri++) {
    const cells = lines[ri + 1].split(',');
    if (cells.length !== header.length) {
      throw new Error(`restart: row ${ri + 1} has ${cells.length} cells, header has ${header.length}`);
    }
    // PointID is expected to be the row index; assert it rather than ignoring a
    // reordered or subsetted file.
    const id = Number(cells[0].trim());
    if (id !== ri) {
      throw new Error(`restart: row ${ri + 1} has PointID ${id}, expected ${ri} (file is not in point order)`);
    }
    for (let ci = 0; ci < names.length; ci++) {
      const raw = cells[ci + 1].trim();
      // Number('') is 0, so a blank cell would parse as a valid zero. For
      // Pressure that reads as "no pressure written" and silently skips the
      // consistency check downstream. Reject the empty string explicitly.
      if (raw === '') {
        throw new Error(`restart: row ${ri + 1} field "${names[ci]}" is empty`);
      }
      const v = Number(raw);
      if (!Number.isFinite(v)) {
        throw new Error(`restart: row ${ri + 1} field "${names[ci]}" is not a finite number: "${raw}"`);
      }
      cols[ci][ri] = v;
    }
  }

  const fields = names.map((name, i) => ({ name, values: cols[i] }));
  return { nPoints, fields, byName: new Map(fields.map((f) => [f.name, f])) };
}

/**
 * Indices whose written Pressure is not strictly positive.
 *
 * Returns the offending point indices rather than a boolean so the caller can
 * say WHERE the state went bad. A non-positive pressure means the run diverged
 * (or the file is malformed); it is never a state worth doing arithmetic on,
 * and Mach-from-conservative would return Infinity or NaN for it.
 */
export function nonPositivePressure(restart: Restart): number[] {
  const p = restart.byName.get('Pressure');
  if (!p) return [];
  const bad: number[] = [];
  for (let i = 0; i < restart.nPoints; i++) if (!(p.values[i] > 0)) bad.push(i);
  return bad;
}

/** The fields a compressible Euler restart is expected to carry. */
export const EULER_REQUIRED_FIELDS = ['x', 'y', 'Density', 'Momentum_x', 'Momentum_y', 'Energy'] as const;

/**
 * Check that a restart carries what an Euler solution needs.
 *
 * Returns every missing field at once: being told about one missing column per
 * run is how a five-minute debug becomes an afternoon.
 */
export function missingEulerFields(restart: Restart): string[] {
  return EULER_REQUIRED_FIELDS.filter((f) => !restart.byName.has(f));
}

/**
 * Pressure from a conservative state, via the ideal-gas relation.
 *
 * p = (γ − 1) · (E − ½ρ|u|²)
 *
 * This exists so the restart can be checked against the history file's
 * residuals without needing SU2 to have written a PRESSURE column, and so the
 * Mach field can be derived rather than trusted.
 */
export function pressureFromConservative(
  rho: number,
  mx: number,
  my: number,
  energy: number,
  gamma = 1.4,
): number {
  const u = mx / rho;
  const v = my / rho;
  return (gamma - 1) * (energy - 0.5 * rho * (u * u + v * v));
}

/** Mach number from a conservative state and a sound speed p/ρ. */
export function machFromConservative(
  rho: number,
  mx: number,
  my: number,
  pressure: number,
  gamma = 1.4,
): number {
  const u = mx / rho;
  const v = my / rho;
  const a = Math.sqrt((gamma * pressure) / rho);
  return Math.sqrt(u * u + v * v) / a;
}

export interface StructuredShockResult {
  betaDeg: number;
  pressureRatio: number;
  validSamples: number;
}

/**
 * Extract an oblique shock from SU2's nodal restart after the caller has
 * verified its coordinates against a structured SU2 mesh. Restart points are
 * flat; `nx` and `ny` restore the mesh's row-major (j * (nx + 1) + i) layout.
 */
export function extractStructuredShock(
  restart: Restart,
  nx: number,
  ny: number,
  options: { gamma?: number; minimumX?: number; columnSkipFraction?: number } = {},
): StructuredShockResult {
  if (!Number.isInteger(nx) || nx < 2 || !Number.isInteger(ny) || ny < 2) {
    throw new Error('shock extraction requires integer nx, ny >= 2');
  }
  if (restart.nPoints !== (nx + 1) * (ny + 1)) {
    throw new Error(`restart has ${restart.nPoints} points; ${nx}×${ny} topology requires ${(nx + 1) * (ny + 1)}`);
  }
  const missing = missingEulerFields(restart);
  if (missing.length) throw new Error(`restart lacks Euler fields: ${missing.join(', ')}`);
  const rho = restart.byName.get('Density')!.values;
  const mx = restart.byName.get('Momentum_x')!.values;
  const my = restart.byName.get('Momentum_y')!.values;
  const energy = restart.byName.get('Energy')!.values;
  const xs = restart.byName.get('x')!.values;
  const ys = restart.byName.get('y')!.values;
  const gamma = options.gamma ?? 1.4;
  const pressure = new Float64Array(restart.nPoints);
  for (let k = 0; k < restart.nPoints; k++) {
    pressure[k] = pressureFromConservative(rho[k], mx[k], my[k], energy[k], gamma);
    if (!(pressure[k] > 0) || !Number.isFinite(pressure[k])) {
      throw new Error(`non-physical pressure at restart point ${k}: ${pressure[k]}`);
    }
  }

  const skip = Math.max(2, Math.floor(nx * (options.columnSkipFraction ?? 0.08)));
  const minimumX = options.minimumX ?? 0.03;
  const samples: { beta: number; ratio: number }[] = [];
  for (let i = skip; i < nx; i++) {
    const x = xs[i];
    if (!(x > minimumX)) continue; // exclude the leading edge / flat plate
    let bestJump = 1.05;
    let bestJ = -1;
    for (let j = 1; j < ny; j++) {
      const below = pressure[(j - 1) * (nx + 1) + i];
      const above = pressure[j * (nx + 1) + i];
      const jump = Math.max(above / below, below / above);
      if (jump > bestJump) {
        bestJump = jump;
        bestJ = j;
      }
    }
    if (bestJ < 1) continue;

    const loIndex = (bestJ - 1) * (nx + 1) + i;
    const hiIndex = bestJ * (nx + 1) + i;
    const pBelow = pressure[loIndex];
    const pAbove = pressure[hiIndex];
    // Locate the jump at the geometric-mean pressure, interpolated linearly
    // between the two adjacent nodal samples.
    const pCross = Math.sqrt(pBelow * pAbove);
    const fraction = (pAbove - pBelow) !== 0 ? (pCross - pBelow) / (pAbove - pBelow) : 0.5;
    const yShock = ys[loIndex] + fraction * (ys[hiIndex] - ys[loIndex]);
    const beta = (Math.atan2(yShock, x) * 180) / Math.PI;

    // Sample each plateau away from the smeared jump: downstream is toward the
    // wall, upstream is above it. Clamp at the mesh bounds for tall shocks.
    const postJ = Math.max(0, bestJ - 4);
    const preJ = Math.min(ny, bestJ + 12);
    const pPost = pressure[postJ * (nx + 1) + i];
    const pPre = pressure[preJ * (nx + 1) + i];
    const ratio = pPost / pPre;
    if (Number.isFinite(beta) && Number.isFinite(ratio) && ratio > 0) samples.push({ beta, ratio });
  }

  if (samples.length < 5) {
    throw new Error(`only ${samples.length} usable shock columns; at least 5 are required`);
  }
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  return {
    betaDeg: median(samples.map((sample) => sample.beta)),
    pressureRatio: median(samples.map((sample) => sample.ratio)),
    validSamples: samples.length,
  };
}

export interface InletRampShockMetric {
  /** Zero-based ramp number in the inlet's compression chain. */
  rampIndex: number;
  /** Median extracted shock angle relative to the local upstream flow, degrees. */
  betaDeg: number;
  /** Median static pressure ratio across this ramp shock. */
  pressureRatio: number;
  /** Exact weak-shock reference values from the design's oblique-shock chain. */
  referenceBetaDeg: number;
  referencePressureRatio: number;
  betaErrorPercent: number;
  pressureRatioErrorPercent: number;
  validSamples: number;
}

/**
 * Exploratory two-ramp extractor for a verified body-fitted inlet restart.
 *
 * It samples pressure jumps over the open-flow segments between ramp corners
 * and cowl lip. It associates them by their geometric origin and continuity of
 * the measured ray angle, using only a broad Mach-cone-to-60-degree search
 * range; analytic shock angles are used only for the returned comparison.
 * Plateau probes and coarse first-order outputs still make this diagnostic,
 * not an acceptance-grade 2% gate. Call only after mesh/restart topology is
 * verified.
 */
export function extractInletRampShocks(
  restart: Restart,
  nx: number,
  ny: number,
  design: InletDesign = DEFAULT_INLET,
  options: {
    gamma?: number;
    maximumRelativeAngleDeg?: number;
    continuityToleranceDeg?: number;
    minimumJumpRatio?: number;
  } = {},
): InletRampShockMetric[] {
  if (!Number.isInteger(nx) || nx < 2 || !Number.isInteger(ny) || ny < 2) {
    throw new Error('inlet shock extraction requires integer nx, ny >= 2');
  }
  if (restart.nPoints !== (nx + 1) * (ny + 1)) {
    throw new Error(`restart has ${restart.nPoints} points; ${nx}×${ny} topology requires ${(nx + 1) * (ny + 1)}`);
  }
  if (design.rampAnglesDeg.length < 2 || design.rampAnglesDeg.length !== design.rampLengthsM.length) {
    throw new Error('inlet shock extraction requires matching geometry for at least two ramps');
  }
  const missing = missingEulerFields(restart);
  if (missing.length) throw new Error(`restart lacks Euler fields: ${missing.join(', ')}`);

  const gamma = options.gamma ?? 1.4;
  const maximumRelativeAngle = options.maximumRelativeAngleDeg ?? 60;
  const continuityTolerance = options.continuityToleranceDeg ?? 8;
  const minimumJump = options.minimumJumpRatio ?? 1.05;
  if (!(maximumRelativeAngle > 20 && maximumRelativeAngle <= 85) || !(continuityTolerance > 0 && continuityTolerance <= 30) || !(minimumJump > 1)) {
    throw new Error('inlet shock extraction requires maximumRelativeAngleDeg in (20,85], continuityToleranceDeg in (0,30], and minimumJumpRatio > 1');
  }

  const rho = restart.byName.get('Density')!.values;
  const mx = restart.byName.get('Momentum_x')!.values;
  const my = restart.byName.get('Momentum_y')!.values;
  const energy = restart.byName.get('Energy')!.values;
  const xs = restart.byName.get('x')!.values;
  const ys = restart.byName.get('y')!.values;
  const pressure = new Float64Array(restart.nPoints);
  for (let k = 0; k < restart.nPoints; k++) {
    pressure[k] = pressureFromConservative(rho[k], mx[k], my[k], energy[k], gamma);
    if (!(pressure[k] > 0) || !Number.isFinite(pressure[k])) {
      throw new Error(`non-physical pressure at restart point ${k}: ${pressure[k]}`);
    }
  }

  const corners = rampPolyline(design.rampAnglesDeg, design.rampLengthsM).points;
  const chain = rampChain(design.mach, design.rampAnglesDeg, gamma);
  if (!chain.attached || chain.steps.some((step) => !(step.shock.betaDeg > 0))) {
    throw new Error('inlet shock extraction requires attached analytic ramp shocks');
  }
  const cowlLipX = design.rampLengthsM[0] * 1.35;
  const toPercent = (actual: number, reference: number) => (100 * (actual - reference)) / reference;
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const metrics: InletRampShockMetric[] = [];

  for (let rampIndex = 0; rampIndex < 2; rampIndex++) {
    const origin = corners[rampIndex];
    const upstreamTurn = design.rampAnglesDeg.slice(0, rampIndex).reduce((sum, angle) => sum + angle, 0);
    const reference = chain.steps[rampIndex].shock;
    const xMin = origin.x + (rampIndex === 0 ? 0.12 : 0.04);
    const xMax = rampIndex === 0 ? corners[1].x - 0.08 : cowlLipX - 0.04;
    const angles: number[] = [];
    const ratios: number[] = [];
    const machAngleDeg = (Math.asin(1 / chain.steps[rampIndex].machIn) * 180) / Math.PI;
    let previousBeta: number | null = null;

    for (let i = 0; i <= nx; i++) {
      const x = xs[i];
      if (x < xMin || x > xMax) continue;
      const dx = x - origin.x;
      if (!(dx > 0)) continue;
      let bestJump = minimumJump;
      let bestJ = -1;

      for (let j = 1; j < ny; j++) {
        const lo = (j - 1) * (nx + 1) + i;
        const hi = j * (nx + 1) + i;
        const localAngle = (Math.atan2(0.5 * (ys[lo] + ys[hi]) - origin.y, dx) * 180) / Math.PI - upstreamTurn;
        if (localAngle < machAngleDeg - 2 || localAngle > maximumRelativeAngle) continue;
        if (previousBeta !== null && Math.abs(localAngle - previousBeta) > continuityTolerance) continue;
        const jump = pressure[lo] > 0 ? pressure[lo] / pressure[hi] : 0;
        if (jump > bestJump) {
          bestJump = jump;
          bestJ = j;
        }
      }
      if (bestJ < 1) continue;

      const lo = (bestJ - 1) * (nx + 1) + i;
      const hi = bestJ * (nx + 1) + i;
      const pBelow = pressure[lo];
      const pAbove = pressure[hi];
      const pCross = Math.sqrt(pBelow * pAbove);
      const fraction = (pAbove - pBelow) !== 0 ? (pCross - pBelow) / (pAbove - pBelow) : 0.5;
      const yShock = ys[lo] + fraction * (ys[hi] - ys[lo]);
      const beta = (Math.atan2(yShock - origin.y, dx) * 180) / Math.PI - upstreamTurn;
      previousBeta = beta;

      // Plateau probes stay on the same vertical line. They are deliberately
      // conservative and remain diagnostic on a coarse first-order solution.
      const postJ = Math.max(0, bestJ - 4);
      // The second ramp shock sits below the first shock; use a shorter
      // upstream probe there to avoid crossing the first ramp's pressure jump.
      const preJ = Math.min(ny, bestJ + (rampIndex === 0 ? 12 : 6));
      const ratio = pressure[postJ * (nx + 1) + i] / pressure[preJ * (nx + 1) + i];
      if (Number.isFinite(beta) && Number.isFinite(ratio) && ratio > 0) {
        angles.push(beta);
        ratios.push(ratio);
      }
    }

    if (angles.length < 5) {
      throw new Error(`ramp ${rampIndex + 1}: only ${angles.length} usable shock columns; at least 5 are required`);
    }
    const betaDeg = median(angles);
    const pressureRatio = median(ratios);
    metrics.push({
      rampIndex,
      betaDeg,
      pressureRatio,
      referenceBetaDeg: reference.betaDeg,
      referencePressureRatio: reference.pressureRatio,
      betaErrorPercent: toPercent(betaDeg, reference.betaDeg),
      pressureRatioErrorPercent: toPercent(pressureRatio, reference.pressureRatio),
      validSamples: angles.length,
    });
  }
  return metrics;
}
