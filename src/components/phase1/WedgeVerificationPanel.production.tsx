import React, { useState } from 'react';
import { Activity, AlertTriangle, CheckCircle, Download, FileText, Package, Play, XCircle } from 'lucide-react';
import type { PipelineResult } from '../../lib/phase1Pipeline';
import { useWedgeSolve } from '../../hooks/useWedgeSolve';
import { buildCepBundle, describeBundle } from '../../lib/cepBundle.production';
import { ProvenanceChip } from '@aeroforge-provenance';

const STAGE_LABELS: Record<string, string> = {
  flight: 'Flight condition',
  theory: 'Exact comparison',
  mesh: 'Grid',
  solve: 'Euler solve',
  post: 'Result extraction',
  export: 'Artifacts',
};

const download = (text: string, filename: string, type: string) => {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

export const WedgeVerificationPanel: React.FC = () => {
  const [angle, setAngle] = useState(10);
  const [mach, setMach] = useState(5.5);
  const [bundleNote, setBundleNote] = useState<string | null>(null);
  const [bundling, setBundling] = useState(false);
  const solve = useWedgeSolve();
  const { status, events, progress, error, mode } = solve;
  const result = solve.result as unknown as PipelineResult | null;

  const run = () => solve.run({ mach, altitudeM: 27_000, wedgeAngleDeg: angle, materialId: 'c-c' });

  const downloadBundle = async () => {
    if (!result) return;
    setBundling(true);
    setBundleNote(null);
    try {
      const bundle = await buildCepBundle({ result });
      const blob = new Blob([bundle.zip as BlobPart], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = bundle.filename;
      anchor.click();
      URL.revokeObjectURL(url);
      setBundleNote(`${describeBundle(bundle)} · ${bundle.filename}`);
    } catch (cause) {
      setBundleNote(`Bundle failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBundling(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="af-glass-card p-4">
        <div className="flex items-start justify-between mb-3">
          <div>
            <h2 className="text-lg font-bold af-gradient-text">Wedge verification</h2>
            <p className="text-xs" style={{ color: '#7688a6' }}>
              Deterministic Euler benchmark graded against exact oblique-shock theory. Exit criterion: beta and pressure ratio within 2 percent.
            </p>
          </div>
          <ProvenanceChip source="solved" detail="The result is produced by the browser benchmark solver during this run. It is not a measured result or an external service record." />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
          <label className="block">
            <span className="text-xs" style={{ color: '#8ba8cc' }}>Wedge angle (degrees)</span>
            <input type="range" min={2} max={20} step={0.5} value={angle} onChange={(event) => setAngle(Number(event.target.value))} disabled={status === 'running'} className="w-full mt-1" />
            <span className="text-sm font-mono" style={{ color: '#00d4ff' }}>{angle.toFixed(1)}°</span>
          </label>
          <label className="block">
            <span className="text-xs" style={{ color: '#8ba8cc' }}>Freestream Mach</span>
            <input type="range" min={3} max={8} step={0.1} value={mach} onChange={(event) => setMach(Number(event.target.value))} disabled={status === 'running'} className="w-full mt-1" />
            <span className="text-sm font-mono" style={{ color: '#00d4ff' }}>M {mach.toFixed(1)}</span>
          </label>
          <div className="flex items-end gap-2">
            {status === 'running' ? (
              <button onClick={solve.cancel} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold" style={{ background: 'rgba(255,59,92,0.12)', border: '1px solid rgba(255,59,92,0.35)', color: '#ff8fa3' }}>
                <XCircle size={14} /> Cancel · {(progress * 100).toFixed(0)} %
              </button>
            ) : (
              <button onClick={run} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold" style={{ background: 'rgba(0,212,255,0.16)', border: '1px solid rgba(0,212,255,0.35)', color: '#00d4ff' }}>
                <Play size={14} /> Run verification
              </button>
            )}
          </div>
        </div>

        {status === 'running' && (
          <>
            <div className="af-progress-bar"><div className="h-full rounded-full transition-all" style={{ width: `${Math.max(3, progress * 100)}%`, background: '#00d4ff' }} /></div>
            <div className="flex items-center gap-2 mt-1.5"><span className="text-xs" style={{ color: '#7688a6', fontSize: 10 }}>{mode === 'worker' ? 'Running in a Web Worker — the interface stays responsive.' : 'Running inline because a Web Worker was unavailable.'}</span></div>
          </>
        )}
        {error && status !== 'failed' && <p role="status" className="mt-2 rounded-md border px-3 py-2 text-xs" style={{ color: '#ffd27a', borderColor: 'rgba(255,170,0,0.3)', background: 'rgba(255,170,0,0.06)' }}>{error}</p>}
      </div>

      {status === 'done' && result && (
        <div className="af-glass-card p-4" style={{ border: `1px solid ${result.meetsExitCriterion ? 'rgba(0,255,136,0.35)' : 'rgba(255,59,92,0.35)'}` }}>
          <div className="flex items-center gap-2 mb-3">
            {result.meetsExitCriterion ? <CheckCircle size={16} style={{ color: '#00ff88' }} /> : <AlertTriangle size={16} style={{ color: '#ffaa00' }} />}
            <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>{result.meetsExitCriterion ? 'Exit criterion met: within 2 percent of exact theory' : 'Outside the 2 percent band — this run is not a verification'}</span>
            <span className="text-xs ml-auto font-mono" style={{ color: '#7688a6' }}>{result.solver.iterations} iters · {(result.elapsedMs / 1000).toFixed(1)} s</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Shock angle beta', computed: `${result.extracted.betaDeg.toFixed(2)}°`, exact: `${result.exact.betaDeg.toFixed(2)}°`, error: result.errors.betaPct },
              { label: 'Pressure ratio p2/p1', computed: result.extracted.pressureRatio.toFixed(3), exact: result.exact.pressureRatio.toFixed(3), error: result.errors.pressurePct },
              { label: 'Residual', computed: result.solver.residualHistory[result.solver.residualHistory.length - 1]?.toExponential(1) ?? 'n/a', exact: '< 1e-5', error: null },
              { label: 'Wall temperature vs limit', computed: `${Math.round(result.wallTemperatureK)} K`, exact: `${result.thermal.serviceLimitK} K`, error: null },
            ].map((metric) => (
              <div key={metric.label} className="p-2 rounded-lg" style={{ background: 'rgba(0,0,0,0.25)' }}>
                <div className="text-xs" style={{ color: '#7688a6', fontSize: 10 }}>{metric.label}</div>
                <div className="text-sm font-mono font-bold" style={{ color: '#00d4ff' }}>{metric.computed}</div>
                <div className="text-xs font-mono" style={{ color: '#7688a6', fontSize: 10 }}>theory {metric.exact}</div>
                {metric.error !== null && <div className="text-xs font-mono" style={{ fontSize: 10, color: Math.abs(metric.error) < 2 ? '#00ff88' : '#ffaa00' }}>{metric.error >= 0 ? '+' : ''}{metric.error.toFixed(2)} %</div>}
              </div>
            ))}
          </div>

          <div className="flex gap-2 mt-3">
            <button onClick={() => download(result.stepText, 'wedge.step', 'application/step')} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'rgba(0,255,136,0.10)', border: '1px solid rgba(0,255,136,0.30)', color: '#00ff88' }}><Download size={12} /> wedge.step</button>
            <button onClick={() => download(result.reportMarkdown, 'report.md', 'text/markdown')} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'rgba(0,212,255,0.10)', border: '1px solid rgba(0,212,255,0.30)', color: '#00d4ff' }}><FileText size={12} /> report.md</button>
            <button onClick={downloadBundle} disabled={bundling} className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" style={{ background: 'rgba(159,95,251,0.10)', border: '1px solid rgba(159,95,251,0.30)', color: '#b98cff', cursor: bundling ? 'wait' : 'pointer' }}><Package size={12} /> {bundling ? 'Hashing…' : 'CEP bundle (.zip)'}</button>
          </div>
          <p className="mt-2 text-xs" style={{ color: '#7688a6', lineHeight: 1.45 }}>Browser benchmark outputs only. Downloads are local artifacts and are not certification records.</p>
          {bundleNote && <div className="text-xs font-mono mt-2" style={{ color: '#7688a6', fontSize: 10 }}>{bundleNote}</div>}
        </div>
      )}

      {status === 'cancelled' && <div className="af-glass-card p-4" style={{ border: '1px solid rgba(255,170,0,0.30)' }}><div className="flex items-center gap-2"><XCircle size={14} style={{ color: '#ffaa00' }} /><span className="text-sm" style={{ color: '#ffd27a' }}>Cancelled before a verified result was produced.</span></div></div>}
      {status === 'failed' && <div className="af-glass-card p-4" style={{ border: '1px solid rgba(255,59,92,0.35)' }}><div className="flex items-center gap-2"><AlertTriangle size={14} style={{ color: '#ff3b5c' }} /><span className="text-sm" style={{ color: '#ff8fa3' }}>{error}</span></div><p className="text-xs mt-2" style={{ color: '#7688a6' }}>No result is reported for a case that could not be solved.</p></div>}

      {events.length > 0 && (
        <div className="af-glass-card p-4">
          <div className="flex items-center gap-2 mb-2"><Activity size={13} style={{ color: '#00d4ff' }} /><span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>Run log</span><span className="text-xs ml-auto font-mono" style={{ color: '#7688a6' }}>{events.length} events</span></div>
          <div className="af-terminal rounded-lg p-3 space-y-0.5" style={{ maxHeight: 260, overflowY: 'auto' }}>
            {events.map((event, index) => <div key={index} className="text-xs font-mono" style={{ fontSize: 10.5 }}><span style={{ color: event.type === 'failed' ? '#ff3b5c' : event.type === 'verdict' ? '#00ff88' : '#5b6580' }}>{event.type.padEnd(8)}</span><span style={{ color: '#8ba8cc' }}>{event.stage ? `[${STAGE_LABELS[event.stage] ?? event.stage}] ` : ''}</span><span style={{ color: event.type === 'failed' ? '#ff8fa3' : '#e8f4ff' }}>{event.message ?? (event.type === 'progress' ? `${event.data?.iteration} iters` : '')}</span></div>)}
          </div>
        </div>
      )}
    </div>
  );
};

export default WedgeVerificationPanel;
