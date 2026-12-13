import { buildZip, sha256Hex, type ZipEntry } from './zip';
import type { PipelineResult } from './phase1Pipeline';
import type { ArtifactRecord, CepBundle, CepManifest, BundleInput } from './cepBundle';

const encoder = new TextEncoder();

function fieldCsv(result: PipelineResult): string {
  const { nx, ny, cx, cy } = result.solver.metrics;
  const primitives = result.solver.primitives;
  const rows = ['x_m,y_m,rho_kg_m3,u_m_s,v_m_s,p_pa,mach'];
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const index = i + 1 + (j + 1) * (nx + 2);
      const u = primitives.u[index];
      const v = primitives.v[index];
      const a = primitives.a[index];
      rows.push([
        cx[i + j * nx].toFixed(6), cy[i + j * nx].toFixed(6),
        primitives.rho[index].toExponential(6), u.toFixed(3), v.toFixed(3),
        primitives.p[index].toFixed(3), (Math.hypot(u, v) / a).toFixed(5),
      ].join(','));
    }
  }
  return `${rows.join('\n')}\n`;
}

function caseJson(result: PipelineResult): string {
  return JSON.stringify({
    schema: 'aeroforge.case.v1',
    geometry: {
      template: 'wedge',
      wedge_angle_deg: result.request.wedgeAngleDeg,
      chord_m: result.geometry.chordM,
      upstream_m: result.geometry.upstreamM,
      box_height_m: result.geometry.heightM,
    },
    freestream: {
      mach: result.request.mach,
      altitude_m: result.request.altitudeM,
      static_pressure_pa: result.flight.staticPressurePa,
      static_temperature_k: result.flight.staticTemperatureK,
      velocity_m_s: result.flight.velocity,
    },
    numerics: {
      scheme: 'FV-MUSCL-minmod-HLLC',
      time_integration: 'explicit-euler-local-time-stepping',
      cfl: 1.2,
      grid: { nx: result.request.nx, ny: result.request.ny },
      iterations_run: result.solver.iterations,
      converged: result.solver.converged,
      final_residual: result.solver.residualHistory[result.solver.residualHistory.length - 1],
    },
  }, null, 2);
}

export async function buildCepBundle(input: BundleInput): Promise<CepBundle> {
  const result = input.result;
  const files: Array<{ path: string; data: string; mediaType: string; description: string }> = [
    {
      path: 'geometry/wedge.step',
      data: result.stepText,
      mediaType: 'application/step',
      description: 'Watertight STEP solid produced by the benchmark geometry writer',
    },
    {
      path: 'case/case.json',
      data: caseJson(result),
      mediaType: 'application/json',
      description: 'Input, numerical settings, and final convergence metadata',
    },
    {
      path: 'results/field.csv',
      data: fieldCsv(result),
      mediaType: 'text/csv',
      description: 'Cell-centred benchmark field values',
    },
    {
      path: 'report/report.md',
      data: result.reportMarkdown,
      mediaType: 'text/markdown',
      description: 'Benchmark comparison report with explicit scope limits',
    },
  ];

  const artifacts: ArtifactRecord[] = [];
  for (const file of files) {
    const bytes = encoder.encode(file.data);
    artifacts.push({
      path: file.path,
      bytes: bytes.length,
      sha256: await sha256Hex(bytes),
      mediaType: file.mediaType,
      description: file.description,
    });
  }

  const manifest: CepManifest = {
    cep_version: '1.1',
    generator: {
      name: 'AeroForge',
      version: 'validated-wedge-euler-v1',
      method: 'deterministic browser Euler benchmark with exact oblique-shock comparison',
    },
    created_utc: input.createdUtc ?? new Date().toISOString(),
    verification: {
      case: `wedge theta=${result.request.wedgeAngleDeg} deg, M=${result.request.mach}, alt=${result.request.altitudeM} m`,
      computed: {
        beta_deg: Number(result.extracted.betaDeg.toFixed(4)),
        pressure_ratio: Number(result.extracted.pressureRatio.toFixed(5)),
      },
      exact: {
        beta_deg: Number(result.exact.betaDeg.toFixed(4)),
        pressure_ratio: Number(result.exact.pressureRatio.toFixed(5)),
      },
      error_pct: {
        beta: Number(result.errors.betaPct.toFixed(3)),
        pressure_ratio: Number(result.errors.pressurePct.toFixed(3)),
      },
      criterion_pct: 2,
      passed: result.meetsExitCriterion,
    },
    case_parameters: {
      mach: result.request.mach,
      altitude_m: result.request.altitudeM,
      wedge_angle_deg: result.request.wedgeAngleDeg,
      material: result.request.materialId,
      grid: `${result.request.nx}x${result.request.ny}`,
      converged: result.solver.converged,
      iterations: result.solver.iterations,
    },
    export_policy_notice: 'This bundle is not a legal, certification, or export-control determination.',
    artifacts,
    manifest_note: 'The archive hash covers manifest.json and every listed artifact; the manifest omits its own self-hash.',
  };

  const entries: ZipEntry[] = [
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    ...files.map((file) => ({ name: file.path, data: file.data })),
  ];
  const zip = buildZip(entries);
  const bundleSha256 = await sha256Hex(zip);
  const angle = String(result.request.wedgeAngleDeg).replace('.', 'p');
  const mach = String(result.request.mach).replace('.', 'p');
  return {
    zip,
    manifest,
    bundleSha256,
    filename: `aeroforge_cep_wedge_t${angle}_M${mach}.zip`,
  };
}

export function describeBundle(bundle: CepBundle): string {
  return `${bundle.manifest.artifacts.length} files · ${(bundle.zip.length / 1024).toFixed(1)} kB · sha256 ${bundle.bundleSha256.slice(0, 12)}…`;
}
