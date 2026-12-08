// Opt-in local engine job path. It is deliberately separate from the browser
// Euler verdict above: this harness submits a fixed, server-controlled SU2 wedge
// job and returns an artifact bundle. Nothing here is a physics verdict, and a
// successful local job stays SCAFFOLD / NOT_RUN until WP1 evidence exists.

import React, { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Download, Server, XCircle } from 'lucide-react';
import { ProvenanceChip } from '../common/Provenance';
import { useJobSolve } from '../../hooks/useJobSolve';
import { SseTransport } from '../../lib/jobTransports';
import { parseArtifactDescriptor } from '../../lib/jobContract';

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

export const EngineJobPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [mach, setMach] = useState(5.5);
  const [theta, setTheta] = useState(10);
  const [meshSize, setMeshSize] = useState(0.04);
  const [note, setNote] = useState<string | null>(null);
  const transport = useMemo(() => new SseTransport('/v1'), []);
  const job = useJobSolve(transport, 'api');

  const descriptor = job.events
    .slice()
    .reverse()
    .map((e) => (e.event === 'artifacts' ? parseArtifactDescriptor(e.data) : null))
    .find((d): d is NonNullable<typeof d> => d !== null);

  const submit = () => {
    setNote(null);
    void job.run({
      schema: 1,
      engine: 'su2-wedge',
      parameters: {
        kind: 'wedge',
        mach,
        theta_deg: theta,
        target_mesh_size_m: meshSize,
      },
    });
  };

  const download = async () => {
    if (!descriptor) return;
    try {
      const artifact = await job.downloadArtifact(descriptor.bundle, descriptor.bundle_sha256);
      setNote(
        `${artifact.name} · sha256 ${artifact.sha256.slice(0, 12)}… · ` +
        (artifact.verified ? 'hash verified' : 'HASH MISMATCH — do not use this bundle'),
      );
    } catch (e) {
      setNote(`Download failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const busy = job.status === 'queued' || job.status === 'running';

  return (
    <div className="af-glass-card p-4" style={{ border: '1px solid rgba(255,170,0,0.22)' }}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <Server size={13} style={{ color: '#ffaa00' }} />
          <span className="text-xs font-semibold" style={{ color: '#ffd27a', fontSize: 10 }}>
            Local engine job · typed transport · SCAFFOLD / NOT_RUN
          </span>
        </span>
        <span className="text-xs font-mono" style={{ color: '#7688a6' }}>
          {open ? 'hide' : 'show'}
        </span>
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <ProvenanceChip
            source="scaffold"
            detail="Same-origin loopback harness with a fixed server-controlled command. No verified engine runner, no physics verdict; engine evidence is NOT_RUN until the CAD/Gmsh/SU2 gate passes."
          />
          <p className="text-xs" style={{ color: '#7688a6', fontSize: 10, lineHeight: 1.5 }}>
            The browser sends only the typed wedge parameters. The server chooses the
            executable, environment, working directory and artifacts. Static UI hosting
            is not a compute boundary and no production security posture is implied.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { label: 'Mach', value: mach, min: 3, max: 8, step: 0.1, set: setMach },
              { label: 'Ramp θ (deg)', value: theta, min: 2, max: 20, step: 0.5, set: setTheta },
              { label: 'Target mesh (m)', value: meshSize, min: 0.005, max: 0.25, step: 0.005, set: setMeshSize },
            ].map((field) => (
              <label key={field.label} className="block">
                <span className="text-xs" style={{ color: '#8ba8cc', fontSize: 10 }}>{field.label}</span>
                <input
                  type="number"
                  className="af-input w-full text-xs"
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={field.value}
                  disabled={busy}
                  onChange={(e) => field.set(Number(e.target.value))}
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={submit}
              disabled={busy}
              className="af-btn-primary flex items-center gap-2 text-xs"
            >
              <Activity size={12} /> Submit local job
            </button>
            {busy && (
              <button
                onClick={() => void job.cancel()}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs"
                style={{ background: 'rgba(255,59,92,0.12)', border: '1px solid rgba(255,59,92,0.35)', color: '#ff8fa3' }}
              >
                <XCircle size={12} /> Cancel
              </button>
            )}
            <span className="text-xs font-mono" style={{ color: '#7688a6', fontSize: 10 }}>
              status: {job.status}{job.jobId ? ` · ${job.jobId.slice(0, 12)}…` : ''}
            </span>
          </div>

          {job.error && (
            <div role="status" className="rounded-md border px-3 py-2 text-xs" style={{
              color: '#ffd27a', borderColor: 'rgba(255,170,0,0.3)', background: 'rgba(255,170,0,0.06)',
            }}>
              <AlertTriangle size={12} className="inline mr-2" /> {job.error}
            </div>
          )}

          {job.events.length > 0 && (
            <div className="af-terminal rounded-lg p-3 space-y-0.5" style={{ maxHeight: 160, overflowY: 'auto' }}>
              {job.events.map((record) => (
                <div key={record.id} className="text-xs font-mono" style={{ fontSize: 10 }}>
                  <span style={{ color: '#5b6580' }}>{record.id}</span>{' '}
                  <span style={{ color: record.event === 'failed' ? '#ff3b5c' : '#00d4ff' }}>
                    {record.event}
                  </span>{' '}
                  <span style={{ color: '#8ba8cc' }}>
                    {typeof record.data.error === 'string'
                      ? record.data.error
                      : typeof record.data.message === 'string' ? record.data.message : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          {descriptor && TERMINAL.has(job.status) && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void download()}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs"
                style={{ background: 'rgba(0,255,136,0.10)', border: '1px solid rgba(0,255,136,0.30)', color: '#00ff88' }}
              >
                <Download size={12} /> Download bundle + verify hash
              </button>
              <span className="text-xs font-mono" style={{ color: '#7688a6', fontSize: 10 }}>
                {descriptor.bundle_sha256.slice(0, 16)}…
              </span>
            </div>
          )}
          {note && (
            <div className="text-xs font-mono" style={{ color: '#7688a6', fontSize: 10 }}>{note}</div>
          )}

          {job.status === 'succeeded' && (
            <p className="text-xs" style={{ color: '#ffd27a', fontSize: 10 }}>
              Local job completed. This is an artifact-handling result only: residual,
              topology and physics verdicts remain NOT_RUN in this panel.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default EngineJobPanel;
