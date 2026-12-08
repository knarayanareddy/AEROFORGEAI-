import React, { useState } from 'react';
import { Box, Layers, ChevronRight, AlertTriangle, Lock } from 'lucide-react';
import { DEFAULT_ANALYSIS as A } from '../../lib/inletDesign';
import { ProvenanceChip } from '../common/Provenance';

// ── Illustrative wireframe sketches ────────────────────────────────────────────
// Hand-drawn SVG profiles kept so the panel layout can be evaluated. They are
// NOT generated geometry: no CAD kernel, mesh or solver is attached, and no
// file has ever been exported from this build. The scramjet inlet is the one
// device with real math behind it — see the Parameter Inspector (derived).
// The others have no data at all and say so.
const ScramjetWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of a mixed-compression scramjet inlet">
    <defs>
      <linearGradient id="sg1" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#00d4ff" stopOpacity="0.8" />
        <stop offset="100%" stopColor="#0066ff" stopOpacity="0.5" />
      </linearGradient>
    </defs>
    {/* Ramps */}
    <path d="M 10 90 L 80 60 L 140 45 L 190 40" stroke="url(#sg1)" strokeWidth="2" fill="none" />
    <path d="M 10 90 L 10 110 L 190 110 L 190 40" stroke="#0066ff" strokeWidth="1" fill="rgba(0,102,255,0.06)" />
    {/* Cowl */}
    <path d="M 80 20 L 190 30 L 190 40 L 140 38 L 80 30 Z" stroke="#00d4ff" strokeWidth="1.5" fill="rgba(0,212,255,0.08)" />
    {/* Shock lines */}
    <line x1="10" y1="90" x2="80" y2="22" stroke="#ff6b2b" strokeWidth="1.5" strokeDasharray="5,3" opacity="0.7" />
    <line x1="80" y1="60" x2="130" y2="30" stroke="#ffaa00" strokeWidth="1" strokeDasharray="4,3" opacity="0.7" />
    {/* Grid */}
    {[30, 60, 90, 120, 150].map(x => (
      <line key={x} x1={x} y1="30" x2={x} y2="100" stroke="rgba(0,212,255,0.06)" strokeWidth="0.5" />
    ))}
    <text x="40" y="15" fill="#00d4ff" fontSize="8" fontFamily="monospace">M∞=5.5</text>
    <text x="150" y="95" fill="#7688a6" fontSize="7" fontFamily="monospace">ISOLATOR</text>
  </svg>
);

const NozzleWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of a convergent-divergent nozzle">
    <defs>
      <linearGradient id="nzg" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#9f5ffb" stopOpacity="0.8" />
        <stop offset="100%" stopColor="#0066ff" stopOpacity="0.5" />
      </linearGradient>
    </defs>
    <path d="M 10 30 Q 80 30 100 55 Q 120 68 190 55" stroke="url(#nzg)" strokeWidth="2" fill="none" />
    <path d="M 10 90 Q 80 90 100 65 Q 120 52 190 65" stroke="url(#nzg)" strokeWidth="2" fill="none" />
    <path d="M 10 30 Q 80 30 100 55 Q 120 68 190 55 L 190 65 Q 120 52 100 65 Q 80 90 10 90 Z"
      fill="rgba(124,58,237,0.08)" stroke="none" />
    <line x1="100" y1="55" x2="100" y2="65" stroke="#ffaa00" strokeWidth="2" />
    <text x="102" y="63" fill="#ffaa00" fontSize="8" fontFamily="monospace">THROAT</text>
    <line x1="10" y1="30" x2="10" y2="90" stroke="rgba(0,212,255,0.3)" strokeWidth="1" />
    <text x="70" y="15" fill="#9f5ffb" fontSize="8" fontFamily="monospace">C-D Bell Nozzle (sketch)</text>
  </svg>
);

const AirfoilWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of an airfoil section">
    <path
      d="M 20 60 Q 68 42 76 40 Q 132 52 180 60"
      stroke="#00ff88" strokeWidth="2" fill="none"
    />
    <path
      d="M 20 60 Q 68 78 76 80 Q 132 68 180 60"
      stroke="#00ff88" strokeWidth="2" fill="none"
    />
    <path
      d="M 20 60 Q 76 40 180 60 Q 76 80 20 60 Z"
      fill="rgba(0,255,136,0.06)"
    />
    <line x1="20" y1="60" x2="180" y2="60" stroke="rgba(0,255,136,0.2)" strokeWidth="1" strokeDasharray="4,3" />
    <text x="10" y="15" fill="#00ff88" fontSize="8" fontFamily="monospace">Symmetric airfoil (sketch)</text>
  </svg>
);

const NoseconeWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of an ogive nosecone">
    <defs>
      <linearGradient id="ncg" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#ffaa00" stopOpacity="0.9" />
        <stop offset="100%" stopColor="#ff6b2b" stopOpacity="0.4" />
      </linearGradient>
    </defs>
    <path d="M 10 60 Q 50 30 120 30 L 190 25 L 190 95 L 120 90 Q 50 90 10 60 Z"
      stroke="url(#ncg)" strokeWidth="2" fill="rgba(255,170,0,0.06)" />
    {[60, 90, 120, 150].map(x => (
      <line key={x} x1={x} y1="30" x2={x} y2="90" stroke="rgba(255,170,0,0.12)" strokeWidth="0.8" />
    ))}
    <circle cx="10" cy="60" r="2" fill="#ffaa00" />
    <text x="14" y="55" fill="#ffaa00" fontSize="8" fontFamily="monospace">Nose tip</text>
    <text x="80" y="15" fill="#ff6b2b" fontSize="8" fontFamily="monospace">Ogive nosecone (sketch)</text>
  </svg>
);

const AerospikWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of a linear aerospike nozzle">
    <defs>
      <linearGradient id="asg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ff6b2b" stopOpacity="0.8" />
        <stop offset="100%" stopColor="#9f5ffb" stopOpacity="0.5" />
      </linearGradient>
    </defs>
    <path d="M 10 60 L 100 45 L 190 40 L 190 80 L 100 75 L 10 60 Z"
      stroke="url(#asg)" strokeWidth="1.5" fill="rgba(255,107,43,0.06)" />
    {[110, 130, 150, 170].map((x, i) => (
      <rect key={x} x={x} y={42 + i * 0.5} width="12" height={36 - i} fill="rgba(255,107,43,0.15)"
        stroke="rgba(255,107,43,0.4)" strokeWidth="0.8" />
    ))}
    <text x="20" y="15" fill="#ff6b2b" fontSize="8" fontFamily="monospace">Linear aerospike (sketch)</text>
  </svg>
);

const NacelleWireframe: React.FC = () => (
  <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label="Illustrative sketch of a turbofan nacelle">
    <ellipse cx="100" cy="60" rx="85" ry="35" stroke="#00d4ff" strokeWidth="1.5" fill="rgba(0,212,255,0.05)" />
    <ellipse cx="20" cy="60" rx="12" ry="28" stroke="#00d4ff" strokeWidth="2" fill="rgba(0,212,255,0.08)" />
    <ellipse cx="28" cy="60" rx="8" ry="22" stroke="#9f5ffb" strokeWidth="1" fill="rgba(124,58,237,0.06)" />
    {[-15, -8, 0, 8, 15].map(dy => (
      <line key={dy} x1="25" y1={60 + dy} x2="32" y2={60 + dy - 3} stroke="rgba(124,58,237,0.4)" strokeWidth="1.5" />
    ))}
    <ellipse cx="183" cy="60" rx="7" ry="14" stroke="#ffaa00" strokeWidth="1.5" fill="rgba(255,170,0,0.06)" />
    <line x1="100" y1="26" x2="100" y2="10" stroke="rgba(0,212,255,0.3)" strokeWidth="3" />
    <text x="40" y="110" fill="#7688a6" fontSize="7" fontFamily="monospace">Turbofan nacelle (sketch)</text>
  </svg>
);

interface Sketch {
  id: string;
  name: string;
  caption: string;
}

const SKETCHES: Sketch[] = [
  { id: 'scramjet-inlet', name: 'Mixed-compression scramjet inlet', caption: 'Phase 1 device — the one sketch with derived math behind it. Not generated CAD.' },
  { id: 'cd-nozzle', name: 'Convergent–divergent bell nozzle', caption: 'Illustrative profile only. No model, mesh or data exists in this build.' },
  { id: 'naca-airfoil', name: 'Airfoil section', caption: 'Illustrative profile only. No model, mesh or data exists in this build.' },
  { id: 'ogive-nosecone', name: 'Ogive nosecone', caption: 'Illustrative profile only. No model, mesh or data exists in this build.' },
  { id: 'aerospike-nozzle', name: 'Linear aerospike nozzle', caption: 'Illustrative profile only. No model, mesh or data exists in this build.' },
  { id: 'turbofan-nacelle', name: 'Turbofan nacelle', caption: 'Illustrative profile only. No model, mesh or data exists in this build.' },
];

const SketchViewer: React.FC<{ id: string }> = ({ id }) => {
  const sketches: Record<string, React.ReactNode> = {
    'scramjet-inlet': <ScramjetWireframe />,
    'cd-nozzle': <NozzleWireframe />,
    'naca-airfoil': <AirfoilWireframe />,
    'ogive-nosecone': <NoseconeWireframe />,
    'aerospike-nozzle': <AerospikWireframe />,
    'turbofan-nacelle': <NacelleWireframe />,
  };
  return (
    <>{sketches[id] ?? <div className="w-full h-full flex items-center justify-center text-xs" style={{ color: '#7688a6' }}>No sketch</div>}</>
  );
};

// ── Parameter inspector — derived inlet math only ─────────────────────────────
const InletDerivedPanel: React.FC = () => {
  const rows: { label: string; value: string }[] = [
    { label: 'Design Mach M∞', value: A.design.mach.toFixed(2) },
    { label: 'Ramp θ₁', value: `${A.design.rampAnglesDeg[0].toFixed(2)}°` },
    { label: 'Ramp θ₂', value: `${A.design.rampAnglesDeg[1].toFixed(2)}°` },
    { label: 'Isolator Mach M_iso', value: A.performance.isolatorMach.toFixed(2) },
    { label: 'Pressure recovery π', value: A.performance.totalPressureRecovery.toFixed(4) },
    ...A.performance.chain.steps.map((st, i) => ({
      label: `Shock ${i + 1} β${i === 0 ? '₁' : '₂'}`,
      value: `${st.shock.betaDeg.toFixed(2)}°`,
    })),
    { label: 'Wall temperature T_aw', value: `${Math.round(A.performance.wallTemperatureK)} K` },
  ];
  return (
    <div className="space-y-2">
      <ProvenanceChip
        source="derived"
        detail="Exact oblique-shock chain + ISA standard atmosphere for the Phase 1 design point. Not a CFD result; wall temperature is the recovery temperature estimate."
      />
      {rows.map(r => (
        <div key={r.label} className="flex items-center justify-between p-2 rounded text-xs"
          style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(0,212,255,0.05)' }}>
          <span style={{ color: '#8ba8cc' }}>{r.label}</span>
          <span className="font-mono font-bold" style={{ color: '#00d4ff' }}>{r.value}</span>
        </div>
      ))}
    </div>
  );
};

const NoDataPanel: React.FC = () => (
  <div className="text-xs space-y-2" style={{ color: '#7688a6' }}>
    <ProvenanceChip
      source="unavailable"
      detail="This sketch is a hand-drawn illustration. No dimensions, materials or performance data exist for it in this build."
    />
    <p>
      No parameters exist for this sketch. It is kept only to show the panel layout.
      Any numbers shown here would be invented, so none are.
    </p>
  </div>
);

const EXPORT_NOTE = 'No export backend is attached — download actions are disabled in this build.';

// ── Main panel ────────────────────────────────────────────────────────────────
const GeometryEnginePanel: React.FC = () => {
  const [selectedId, setSelectedId] = useState('scramjet-inlet');
  const selected = SKETCHES.find(s => s.id === selectedId) ?? SKETCHES[0];
  const isInlet = selected.id === 'scramjet-inlet';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold af-gradient-text">Aerospace Geometry</h2>
          <p className="text-xs" style={{ color: '#7688a6' }}>
            Illustrative sketches + the one device with derived math — no CAD kernel attached
          </p>
        </div>
        <span className="af-badge-info">{SKETCHES.length} sketches · 1 derived device</span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* ── Left: sketch list ─────────────────────────── */}
        <div className="af-glass-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Box size={14} style={{ color: '#00d4ff' }} />
            <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Component Sketches</span>
          </div>
          <div className="space-y-2">
            {SKETCHES.map(sketch => (
              <button
                key={sketch.id}
                onClick={() => setSelectedId(sketch.id)}
                className="w-full text-left p-3 rounded-lg transition-all"
                aria-pressed={selectedId === sketch.id}
                style={{
                  background: selectedId === sketch.id ? 'rgba(0,212,255,0.08)' : 'rgba(0,0,0,0.2)',
                  border: `1px solid ${selectedId === sketch.id ? 'rgba(0,212,255,0.2)' : 'rgba(0,212,255,0.05)'}`,
                }}
              >
                <div className="text-xs font-semibold" style={{ color: selectedId === sketch.id ? '#00d4ff' : '#e8f4ff' }}>
                  {sketch.name}
                </div>
                <div className="text-xs mt-1" style={{ color: '#7688a6', fontSize: '10px' }}>
                  {sketch.caption}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* ── Center: viewport ──────────────────────────── */}
        <div className="af-glass-card overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'rgba(0,212,255,0.08)' }}>
            <div className="flex items-center gap-2">
              <Layers size={13} style={{ color: '#00d4ff' }} />
              <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>Sketch Viewport</span>
            </div>
            <span className="text-xs" style={{ color: '#7688a6' }} title="No model, kernel or mesh is attached; this is a static illustration.">
              illustrative · static
            </span>
          </div>
          <div
            className="af-cad-viewport"
            style={{ height: '240px', padding: '12px' }}
          >
            <SketchViewer id={selected.id} />
          </div>
          <div className="px-4 py-2 border-t" style={{ borderColor: 'rgba(0,212,255,0.08)' }}>
            <span className="text-xs" style={{ color: '#00d4ff' }}>{selected.name}</span>
            <span className="text-xs ml-2" style={{ color: '#7688a6' }}>— not a generated model</span>
          </div>
        </div>

        {/* ── Right: inspector + export ─────────────────── */}
        <div className="space-y-4">
          <div className="af-glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <ChevronRight size={13} style={{ color: '#00d4ff' }} />
              <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Parameter Inspector</span>
              {isInlet && <span className="af-badge-pass ml-auto">DERIVED</span>}
            </div>
            {isInlet ? <InletDerivedPanel /> : <NoDataPanel />}
          </div>

          {/* Export — disabled: no backend, no files */}
          <div className="af-glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs font-bold tracking-widest uppercase" style={{ color: '#7688a6' }}>
                Export Formats
              </span>
              <Lock size={12} style={{ color: '#ffaa00', marginLeft: 'auto' }} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {['STEP', 'IGES', 'STL', 'BREP', 'OBJ', 'DXF'].map(fmt => (
                <button
                  key={fmt}
                  disabled
                  title={EXPORT_NOTE}
                  className="py-2 rounded text-xs font-mono font-semibold"
                  style={{ background: 'rgba(0,212,255,0.03)', border: '1px solid rgba(0,212,255,0.08)', color: '#5b6580', cursor: 'not-allowed' }}
                >
                  {fmt}
                </button>
              ))}
            </div>
            <p className="text-xs mt-3 flex items-start gap-1.5" role="note" style={{ color: '#8ba8cc' }}>
              <AlertTriangle size={12} style={{ color: '#ffaa00', flexShrink: 0, marginTop: 2 }} />
              {EXPORT_NOTE}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GeometryEnginePanel;
