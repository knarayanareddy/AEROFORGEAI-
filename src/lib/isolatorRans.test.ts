import { describe, expect, it } from 'vitest';
import {
  buildIsolatorDuctMesh,
  buildIsolatorRansConfig,
  DEFAULT_ISOLATOR_RANS_OPTIONS,
  deriveIsolatorInletState,
  validateIsolatorRansOptions,
  writeIsolatorDuctMesh,
} from './isolatorRans';

describe('separate isolator RANS case', () => {
  it('derives its uniform inlet from the two-ramp analytic chain', () => {
    const state = deriveIsolatorInletState();
    expect(state.mach).toBeCloseTo(4.131371, 5);
    expect(state.rampPressureRatio).toBeCloseTo(4.662094, 5);
    expect(state.rampTemperatureRatio).toBeGreaterThan(1);
    expect(state.pressurePa).toBeGreaterThan(8_000);
    expect(state.temperatureK).toBeGreaterThan(350);
    expect(state.velocityMS).toBeGreaterThan(1_000);
    expect(state.densityKgM3).toBeGreaterThan(0);
    expect(state.viscosityPaS).toBeGreaterThan(0);
  });

  it('creates a symmetric wall-clustered duct grid with specified first-cell height', () => {
    const options = { ...DEFAULT_ISOLATOR_RANS_OPTIONS, nx: 12, ny: 20 };
    const mesh = buildIsolatorDuctMesh(options);
    const stride = options.nx + 1;
    expect(mesh.x.length).toBe((options.nx + 1) * (options.ny + 1));
    expect(mesh.y[0]).toBe(0);
    expect(mesh.y[options.ny * stride]).toBe(options.heightM);
    expect(mesh.y[stride] - mesh.y[0]).toBeCloseTo(options.firstCellHeightM, 12);
    expect(options.heightM - mesh.y[(options.ny - 1) * stride]).toBeCloseTo(options.firstCellHeightM, 12);
    for (let j = 0; j <= options.ny; j++) {
      expect(mesh.y[j * stride]).toBeCloseTo(options.heightM - mesh.y[(options.ny - j) * stride], 12);
    }
    expect(mesh.wallNormalGrowthRatio).toBeGreaterThan(1);
  });

  it('writes the structured quads and matching wall/inlet/outlet face markers', () => {
    const options = { ...DEFAULT_ISOLATOR_RANS_OPTIONS, nx: 4, ny: 8 };
    const text = writeIsolatorDuctMesh(buildIsolatorDuctMesh(options));
    expect(text).toContain(`NPOIN= ${(options.nx + 1) * (options.ny + 1)}`);
    expect(text).toContain(`NELEM= ${options.nx * options.ny}`);
    expect(text).toContain('9 0 1 6 5 0');
    expect(text).toContain('MARKER_TAG= wall');
    expect(text).toContain('MARKER_TAG= inlet');
    expect(text).toContain('MARKER_TAG= outlet');
    expect(text.match(/MARKER_ELEMS= 8/g)).toHaveLength(3);
  });

  it('configures a time-accurate SST RANS duct with explicit back pressure', () => {
    const options = { ...DEFAULT_ISOLATOR_RANS_OPTIONS, nx: 12, ny: 20, backPressureRatio: 4 };
    const cfg = buildIsolatorRansConfig(options);
    const state = deriveIsolatorInletState();
    expect(cfg).toContain('SOLVER= RANS');
    expect(cfg).toContain('KIND_TURB_MODEL= SST');
    expect(cfg).toContain('TIME_MARCHING= DUAL_TIME_STEPPING-2ND_ORDER');
    expect(cfg).toContain('MARKER_INLET_TURBULENT= ( inlet, 0.05, 10 )');
    expect(cfg).toContain(`MARKER_OUTLET= ( outlet, ${Number((state.pressurePa * 4).toPrecision(12))} )`);
    expect(cfg).toContain('MARKER_HEATFLUX= ( wall, 0.0 )');
    expect(cfg).toContain('% NOT a validated shock-train prediction.');
  });

  it('rejects nonsymmetric grids and impossible near-wall spacing', () => {
    const options = { ...DEFAULT_ISOLATOR_RANS_OPTIONS };
    expect(() => validateIsolatorRansOptions({ ...options, ny: 9 })).toThrow(/even integer/);
    expect(() => buildIsolatorDuctMesh({ ...options, ny: 4, firstCellHeightM: 0.06 })).toThrow(/too large/);
    expect(() => validateIsolatorRansOptions({ ...options, backPressureRatio: 0 })).toThrow(/backPressureRatio/);
  });
});
