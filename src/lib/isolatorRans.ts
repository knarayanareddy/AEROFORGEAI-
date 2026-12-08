// Separate reduced-domain SU2 RANS setup for the isolator only.
//
// This is intentionally separate from the Phase 2 Euler inlet generator. It
// accepts a uniform post-ramp state, models a straight duct with compressible
// SST RANS, and requires an explicit back-pressure ratio. It is a research
// scaffold: no shock-train prediction is accepted until time-step, grid,
// turbulence-inflow, and back-pressure sensitivity are established.

import { atmosphereAt } from './atmosphere';
import { DEFAULT_INLET } from './inlet';
import { GAMMA_AIR, R_AIR } from './obliqueShock';
import { rampChain } from './obliqueShock';

export interface IsolatorRansOptions {
  lengthM: number;
  heightM: number;
  nx: number;
  ny: number;
  /** First wall-normal cell height at both walls. */
  firstCellHeightM: number;
  /** Outlet static pressure divided by the analytic ramp-chain inlet static pressure. */
  backPressureRatio: number;
  timeStepS: number;
  timeIterations: number;
  innerIterations: number;
  turbulenceIntensity: number;
  turbulentToLaminarViscosityRatio: number;
}

export const DEFAULT_ISOLATOR_RANS_OPTIONS: IsolatorRansOptions = {
  lengthM: DEFAULT_INLET.isolatorLengthM,
  heightM: DEFAULT_INLET.isolatorHeightM,
  nx: 240,
  ny: 120,
  firstCellHeightM: 5e-6,
  // Explicitly exploratory, not a measured combustor / isolator operating point.
  backPressureRatio: 5,
  timeStepS: 1e-6,
  timeIterations: 1000,
  innerIterations: 20,
  turbulenceIntensity: 0.05,
  turbulentToLaminarViscosityRatio: 10,
};

export interface IsolatorInletState {
  mach: number;
  pressurePa: number;
  temperatureK: number;
  densityKgM3: number;
  velocityMS: number;
  viscosityPaS: number;
  rampPressureRatio: number;
  rampTemperatureRatio: number;
}

export interface IsolatorDuctMesh {
  nx: number;
  ny: number;
  lengthM: number;
  heightM: number;
  firstCellHeightM: number;
  wallNormalGrowthRatio: number;
  x: Float64Array;
  y: Float64Array;
}

function requirePositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be finite and positive`);
}

export function validateIsolatorRansOptions(options: IsolatorRansOptions): void {
  requirePositive('lengthM', options.lengthM);
  requirePositive('heightM', options.heightM);
  requirePositive('firstCellHeightM', options.firstCellHeightM);
  requirePositive('backPressureRatio', options.backPressureRatio);
  requirePositive('timeStepS', options.timeStepS);
  requirePositive('turbulentToLaminarViscosityRatio', options.turbulentToLaminarViscosityRatio);
  if (!Number.isInteger(options.nx) || options.nx < 2) throw new Error('nx must be an integer >= 2');
  if (!Number.isInteger(options.ny) || options.ny < 4 || options.ny % 2 !== 0) {
    throw new Error('ny must be an even integer >= 4 for symmetric wall clustering');
  }
  if (!Number.isInteger(options.timeIterations) || options.timeIterations < 1) {
    throw new Error('timeIterations must be a positive integer');
  }
  if (!Number.isInteger(options.innerIterations) || options.innerIterations < 1) {
    throw new Error('innerIterations must be a positive integer');
  }
  if (!(options.turbulenceIntensity > 0 && options.turbulenceIntensity < 1)) {
    throw new Error('turbulenceIntensity must be in (0,1)');
  }
}

/** Derive a uniform duct-entry state from the design's inviscid ramp chain. */
export function deriveIsolatorInletState(): IsolatorInletState {
  const atmosphere = atmosphereAt(DEFAULT_INLET.altitudeM);
  const chain = rampChain(DEFAULT_INLET.mach, DEFAULT_INLET.rampAnglesDeg);
  const temperatureRatio = chain.steps.reduce((ratio, step) => ratio * step.shock.temperatureRatio, 1);
  const temperatureK = atmosphere.temperatureK * temperatureRatio;
  const pressurePa = atmosphere.pressurePa * chain.pressureRatio;
  const densityKgM3 = pressurePa / (R_AIR * temperatureK);
  const velocityMS = chain.machOut * Math.sqrt(GAMMA_AIR * R_AIR * temperatureK);
  const viscosityPaS = 1.716e-5 * (temperatureK / 273.15) ** 1.5 * (273.15 + 110.4) / (temperatureK + 110.4);
  return {
    mach: chain.machOut,
    pressurePa,
    temperatureK,
    densityKgM3,
    velocityMS,
    viscosityPaS,
    rampPressureRatio: chain.pressureRatio,
    rampTemperatureRatio: temperatureRatio,
  };
}

function geometricHalfGrid(halfCells: number, halfHeight: number, firstCellHeight: number): {
  nodes: number[];
  ratio: number;
} {
  if (firstCellHeight * halfCells >= halfHeight) {
    throw new Error('firstCellHeightM is too large for the selected ny and duct height');
  }
  const sum = (ratio: number) => {
    if (Math.abs(ratio - 1) < 1e-12) return firstCellHeight * halfCells;
    return firstCellHeight * (ratio ** halfCells - 1) / (ratio - 1);
  };
  let low = 1;
  let high = 2;
  while (sum(high) < halfHeight) high *= 2;
  for (let k = 0; k < 100; k++) {
    const mid = (low + high) / 2;
    if (sum(mid) < halfHeight) low = mid;
    else high = mid;
  }
  const ratio = (low + high) / 2;
  const lowerNodes = [0];
  let y = 0;
  let dy = firstCellHeight;
  for (let j = 0; j < halfCells; j++) {
    y += dy;
    lowerNodes.push(y);
    dy *= ratio;
  }
  // Make the centerline exact, then mirror the lower half so both walls have
  // identical near-wall spacing. This is a mesh-generation constraint, not a
  // y+ result; y+ still has to be computed from an actual viscous solution.
  lowerNodes[halfCells] = halfHeight;
  const full = [...lowerNodes];
  for (let j = halfCells - 1; j >= 0; j--) full.push(2 * halfHeight - lowerNodes[j]);
  return { nodes: full, ratio };
}

export function buildIsolatorDuctMesh(options: IsolatorRansOptions): IsolatorDuctMesh {
  validateIsolatorRansOptions(options);
  const { nx, ny, lengthM, heightM, firstCellHeightM } = options;
  const half = geometricHalfGrid(ny / 2, heightM / 2, firstCellHeightM);
  const x = new Float64Array((nx + 1) * (ny + 1));
  const y = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const k = i + j * (nx + 1);
      x[k] = lengthM * i / nx;
      y[k] = half.nodes[j];
    }
  }
  return { nx, ny, lengthM, heightM, firstCellHeightM, wallNormalGrowthRatio: half.ratio, x, y };
}

const fmt = (value: number) => value.toExponential(15);

/** SU2 ASCII mesh for an isolated, constant-area 2-D duct. */
export function writeIsolatorDuctMesh(mesh: IsolatorDuctMesh): string {
  const { nx, ny, x, y } = mesh;
  const id = (i: number, j: number) => i + j * (nx + 1);
  const out = ['NDIME= 2', `NPOIN= ${(nx + 1) * (ny + 1)}`];
  for (let k = 0; k < x.length; k++) out.push(`${fmt(x[k])} ${fmt(y[k])}`);
  out.push(`NELEM= ${nx * ny}`);
  let cell = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      out.push(`9 ${id(i, j)} ${id(i + 1, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)} ${cell++}`);
    }
  }
  const markers: { tag: string; edges: [number, number][] }[] = [
    { tag: 'wall', edges: [] },
    { tag: 'inlet', edges: [] },
    { tag: 'outlet', edges: [] },
  ];
  for (let i = 0; i < nx; i++) {
    markers[0].edges.push([id(i, 0), id(i + 1, 0)], [id(i + 1, ny), id(i, ny)]);
  }
  for (let j = 0; j < ny; j++) {
    markers[1].edges.push([id(0, j + 1), id(0, j)]);
    markers[2].edges.push([id(nx, j), id(nx, j + 1)]);
  }
  out.push(`NMARK= ${markers.length}`);
  for (const marker of markers) {
    out.push(`MARKER_TAG= ${marker.tag}`, `MARKER_ELEMS= ${marker.edges.length}`);
    for (const [a, b] of marker.edges) out.push(`3 ${a} ${b}`);
  }
  return `${out.join('\n')}\n`;
}

export function buildIsolatorRansConfig(options: IsolatorRansOptions, meshFilename = 'isolator.su2'): string {
  validateIsolatorRansOptions(options);
  const state = deriveIsolatorInletState();
  const backPressurePa = options.backPressureRatio * state.pressurePa;
  const reynoldsNumber = state.densityKgM3 * state.velocityMS * options.heightM / state.viscosityPaS;
  const number = (x: number) => Number(x.toPrecision(12)).toString();
  return `% AeroForge isolated-duct RANS research case (SU2 v8.6.0 syntax)\n% NOT a validated shock-train prediction.\n% Inlet state: analytic inviscid two-ramp chain; uniform turbulence/profile assumption.\n% Outlet pressure ratio and turbulence inputs are explicit exploratory assumptions.\n\n` +
`SOLVER= RANS\nKIND_TURB_MODEL= SST\nMATH_PROBLEM= DIRECT\nRESTART_SOL= NO\n\n` +
`MACH_NUMBER= ${number(state.mach)}\nAOA= 0.0\nFREESTREAM_PRESSURE= ${number(state.pressurePa)}\nFREESTREAM_TEMPERATURE= ${number(state.temperatureK)}\nFREESTREAM_OPTION= TEMPERATURE_FS\nREYNOLDS_NUMBER= ${number(reynoldsNumber)}\nREYNOLDS_LENGTH= ${number(options.heightM)}\nREF_LENGTH= ${number(options.heightM)}\nREF_AREA= ${number(options.heightM)}\n\n` +
`MESH_FILENAME= ${meshFilename}\nMESH_FORMAT= SU2\n\n` +
`FLUID_MODEL= STANDARD_AIR\nVISCOSITY_MODEL= SUTHERLAND\nMU_REF= 1.716E-5\nMU_T_REF= 273.15\nSUTHERLAND_CONSTANT= 110.4\nPRANDTL_LAM= 0.72\nPRANDTL_TURB= 0.90\n\n` +
`MARKER_HEATFLUX= ( wall, 0.0 )\nMARKER_SUPERSONIC_INLET= ( inlet, ${number(state.temperatureK)}, ${number(state.pressurePa)}, ${number(state.velocityMS)}, 0.0, 0.0 )\nMARKER_INLET_TURBULENT= ( inlet, ${number(options.turbulenceIntensity)}, ${number(options.turbulentToLaminarViscosityRatio)} )\nMARKER_OUTLET= ( outlet, ${number(backPressurePa)} )\nMARKER_PLOTTING= ( wall )\nMARKER_MONITORING= ( wall )\n\n` +
`TIME_DOMAIN= YES\nTIME_MARCHING= DUAL_TIME_STEPPING-2ND_ORDER\nTIME_STEP= ${number(options.timeStepS)}\nTIME_ITER= ${options.timeIterations}\nINNER_ITER= ${options.innerIterations}\n\n` +
`NUM_METHOD_GRAD= WEIGHTED_LEAST_SQUARES\nCONV_NUM_METHOD_FLOW= AUSMPLUSUP\nMUSCL_FLOW= YES\nSLOPE_LIMITER_FLOW= VENKATAKRISHNAN\nTIME_DISCRE_FLOW= EULER_IMPLICIT\nCONV_NUM_METHOD_TURB= SCALAR_UPWIND\nMUSCL_TURB= NO\nTIME_DISCRE_TURB= EULER_IMPLICIT\nCFL_NUMBER= 1.0\nCFL_ADAPT= NO\nLINEAR_SOLVER= FGMRES\nLINEAR_SOLVER_PREC= LU_SGS\nLINEAR_SOLVER_ERROR= 1E-5\nLINEAR_SOLVER_ITER= 10\n\n` +
`CONV_RESIDUAL_MINVAL= -8\nCONV_STARTITER= 10\nOUTPUT_FILES= ( RESTART_ASCII, PARAVIEW_ASCII, SURFACE_CSV )\nVOLUME_OUTPUT= ( COORDINATES, SOLUTION, PRIMITIVE )\nSCREEN_OUTPUT= ( TIME_ITER, INNER_ITER, RMS_DENSITY, RMS_ENERGY, RMS_TKE, RMS_DISSIPATION )\nHISTORY_OUTPUT= ( TIME_ITER, RMS_RES )\nOUTPUT_WRT_FREQ= 100\n`;
}
