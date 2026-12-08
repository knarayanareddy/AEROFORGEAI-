import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Wind, Activity, Play, Settings, BarChart2,
  Clock, Layers, Download
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend, AreaChart, Area
} from 'recharts';
import { DEFAULT_ANALYSIS as A } from '../../lib/inletDesign';
import { pressureCoefficient } from '../../lib/obliqueShock';
import { ProvenanceChip } from '../common/Provenance';
import {
  CONVERGENCE_DATA, PRESSURE_DISTRIBUTION,
  CFD_AGENT_STEPS
} from '../../data/aeroforgeSimulationData';
import { useInterval } from '../../utils/hooks';

// ── Mach Contour Visualization ─────────────────────────────────────────────────
const MachContourViz: React.FC = () => {
  // Synthetic, hand-built field for layout preview — NOT a solver output.
  // Rendered statically; the old version oscillated every 50ms to feel "live".
  const getMachColor = (mach: number) => {
    // Subsonic: blue, transonic: green, supersonic: yellow, hypersonic: red
    if (mach < 1.5) return `hsl(220, 90%, ${30 + mach * 20}%)`;
    if (mach < 2.5) return `hsl(${180 - (mach - 1.5) * 60}, 90%, 50%)`;
    if (mach < 4.0) return `hsl(${120 - (mach - 2.5) * 40}, 90%, 50%)`;
    return `hsl(${60 - (mach - 4.0) * 10}, 90%, 55%)`;
  };

  // Inlet flow visualization cells
  const cols = 48;
  const rows = 22;
  const cells = useMemo(() => {
    const arr = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const xN = col / cols;
        const yN = row / rows;

        // Geometry: ramp cuts into flow
        const rampY1 = 0.85 - xN * 0.25;  // lower ramp
        const cowlY = 0.45 - xN * 0.05;   // upper cowl (after ~40%)
        const inCowl = xN > 0.4;

        // Is this cell inside the duct?
        const inDuct = yN > rampY1 && (!inCowl || yN < cowlY + 0.15);
        const onWall = yN <= rampY1 + 0.03 || (inCowl && yN >= cowlY - 0.02 && yN < cowlY + 0.03);

        let mach = 0;
        if (inDuct && !onWall) {
          // Simulate shock structure
          const shock1x = 0.15 + yN * 0.3;
          const shock2x = 0.35 + yN * 0.2;
          if (xN < shock1x) mach = 5.5 - yN * 0.3;
          else if (xN < shock2x) mach = 5.5 - 1.2 - (xN - shock1x) * 4 - yN * 0.2;
          else mach = 5.5 - 2.0 - (xN - shock2x) * 3 - yN * 0.1;
          mach = Math.max(1.2, Math.min(5.8, mach));
        }

        arr.push({ row, col, mach, inDuct, onWall });
      }
    }
    return arr;
  }, []);

  return (
    <div className="relative rounded-xl overflow-hidden" style={{ background: '#020814' }}>
      {/* Mach grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, 1fr)`,
          gridTemplateRows: `repeat(${rows}, 1fr)`,
          height: '200px',
          padding: '8px',
        }}
      >
        {cells.map((cell, i) => (
          <div
            key={i}
            style={{
              background: cell.onWall
                ? 'rgba(0,212,255,0.5)'
                : cell.inDuct
                  ? getMachColor(cell.mach)
                  : 'transparent',
              opacity: cell.inDuct || cell.onWall ? 1 : 0,
            }}
          />
        ))}
      </div>

      {/* Labels */}
      <div className="absolute inset-0 pointer-events-none p-2">
        <div className="flex justify-between items-start">
          <div className="text-xs font-mono" style={{ color: 'rgba(255,255,255,0.6)' }}>M∞=5.5</div>
          <div className="text-xs font-mono" style={{ color: 'rgba(255,255,255,0.6)' }}>
            ISOLATOR M≈{A.performance.isolatorMach.toFixed(1)}
          </div>
        </div>
        <div className="absolute bottom-2 left-2 text-xs font-mono" style={{ color: 'rgba(255,255,255,0.4)' }}>
          synthetic field · not a solver output
        </div>
      </div>

      {/* Colorbar */}
      <div className="absolute right-2 top-2 bottom-2 w-4 rounded overflow-hidden">
        <div
          className="w-full h-full"
          style={{
            background: 'linear-gradient(to bottom, hsl(0,90%,55%), hsl(60,90%,55%), hsl(120,90%,50%), hsl(220,90%,50%)',
          }}
        />
      </div>
      <div className="absolute right-7 top-2 text-xs font-mono" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '9px' }}>5.5</div>
      <div className="absolute right-7 bottom-2 text-xs font-mono" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '9px' }}>1.2</div>
      <div
        className="absolute right-6 top-1/2 text-xs font-mono"
        style={{ color: 'rgba(255,255,255,0.4)', fontSize: '9px', transform: 'rotate(90deg) translateX(-50%)', transformOrigin: 'center' }}
      >
        Mach
      </div>
    </div>
  );
};

// ── Custom Tooltip ─────────────────────────────────────────────────────────────
const CustomTooltip: React.FC<{ active?: boolean; payload?: { color: string; name: string; value: number }[]; label?: number }> = ({ active, payload, label }) => {
  if (!active || !payload) return null;
  return (
    <div className="rounded-lg p-3" style={{
      background: 'rgba(8,13,26,0.98)',
      border: '1px solid rgba(0,212,255,0.15)',
      fontSize: '11px',
    }}>
      <div style={{ color: '#7688a6', marginBottom: 4 }}>Iteration: {label}</div>
      {payload.map((p) => (
        <div key={p.name} style={{ color: p.color }}>
          {p.name}: {typeof p.value === 'number' ? p.value.toExponential(2) : p.value}
        </div>
      ))}
    </div>
  );
};

// ── CFD Solver Config ──────────────────────────────────────────────────────────
const SolverConfigPanel: React.FC = () => {
  const [solver, setSolver] = useState('rhoCentralFoam');
  const [turbulence, setTurbulence] = useState('k-ω SST');
  const [cfl, setCfl] = useState(0.5);
  const [maxIter, setMaxIter] = useState(500);

  const solvers = [
    { id: 'rhoCentralFoam', label: 'rhoCentralFoam', desc: 'Density-based, compressible, hypersonic' },
    { id: 'rhoSimpleFoam', label: 'rhoSimpleFoam', desc: 'Steady RANS, compressible' },
    { id: 'sonicFoam', label: 'sonicFoam', desc: 'Transient, compressible, LES-ready' },
    // NOTE: the previous entry named a solver that does not exist. PISO is an
    // OpenFOAM pressure-velocity algorithm; SU2's density-based RANS solver is
    // SU2_CFD, which is what is offered here.
    { id: 'su2cfd', label: 'SU2_CFD', desc: 'Density-based steady RANS, adjoint' },
  ];

  const turbModels = ['k-ω SST', 'k-ε Realizable', 'Spalart-Allmaras', 'LES (Dynamic)', 'DNS (HPC)'];

  return (
    <div className="space-y-4">
      {/* Configuration preview — nothing here is applied; no solver is attached */}
      <p className="text-xs px-1" role="note" style={{ color: '#8ba8cc' }}>
        Configuration preview only. These controls describe how a future Phase 2 solve would be
        set up; they are transmitted nowhere and no launch occurs from this panel.
      </p>

      {/* Boundary Conditions */}
      <div>
        <div className="af-section-label mb-2">BOUNDARY CONDITIONS — DERIVED FROM ISA · preview of the CEP handoff</div>
        <p className="text-xs mb-2" style={{ color: '#7688a6' }}>
          These are the values a future CEP package would carry, computed locally from the ISA table.
          No CEP file exists and nothing has been handed to any solver.
        </p>
        <div className="af-terminal rounded-lg p-3">
          <div className="space-y-1 text-xs font-mono">
            {[
              { label: 'altitude', val: `${(A.flight.altitudeM / 1000).toFixed(0)} km (ISA)`, color: '#00d4ff' },
              { label: 'inlet.Mach', val: A.flight.mach.toFixed(2), color: '#00ff88' },
              { label: 'inlet.p_static', val: `${A.flight.staticPressurePa.toFixed(0)} Pa`, color: '#9f5ffb' },
              { label: 'inlet.T_static', val: `${A.flight.staticTemperatureK.toFixed(1)} K`, color: '#ffaa00' },
              { label: 'inlet.p_total', val: `${(A.flight.totalPressurePa / 1e6).toFixed(3)} MPa`, color: '#9f5ffb' },
              { label: 'inlet.T_total', val: `${A.flight.totalTemperatureK.toFixed(0)} K`, color: '#ffaa00' },
              { label: 'inlet.velocity', val: `${A.flight.velocity.toFixed(0)} m/s`, color: '#00d4ff' },
              { label: 'outlet.type', val: 'supersonic outflow', color: '#00d4ff' },
              { label: 'wall.type', val: 'no-slip + adiabatic', color: '#ff6b2b' },
              { label: 'symmetry.type', val: 'symmetryPlane', color: '#8ba8cc' },
            ].map((item) => (
              <div key={item.label} className="flex gap-3">
                <span style={{ color: '#7688a6', width: '160px', flexShrink: 0 }}>{item.label}</span>
                <span style={{ color: item.color }}>{item.val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Solver Selection */}
      <div>
        <div className="af-section-label mb-2">SOLVER</div>
        <div className="space-y-1.5">
          {solvers.map((s) => (
            <button
              key={s.id}
              onClick={() => setSolver(s.id)}
              className="w-full flex items-start gap-3 p-2.5 rounded-lg text-left transition-all"
              style={{
                background: solver === s.id ? 'rgba(0,212,255,0.08)' : 'rgba(0,0,0,0.2)',
                border: `1px solid ${solver === s.id ? 'rgba(0,212,255,0.2)' : 'rgba(0,212,255,0.05)'}`,
              }}
            >
              <div
                className="w-4 h-4 rounded-full border-2 flex-shrink-0 mt-0.5"
                style={{
                  borderColor: solver === s.id ? '#00d4ff' : '#7688a6',
                  background: solver === s.id ? '#00d4ff' : 'transparent',
                }}
              />
              <div>
                <div className="text-xs font-semibold font-mono" style={{ color: solver === s.id ? '#00d4ff' : '#8ba8cc' }}>{s.label}</div>
                <div className="text-xs" style={{ color: '#7688a6', fontSize: '10px' }}>{s.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Turbulence */}
      <div>
        <div className="af-section-label mb-2">TURBULENCE MODEL</div>
        <select
          value={turbulence}
          onChange={e => setTurbulence(e.target.value)}
          className="af-input text-xs"
          style={{ background: 'rgba(8,13,26,0.9)' }}
        >
          {turbModels.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {/* Numerical Controls */}
      <div>
        <div className="af-section-label mb-2">NUMERICAL CONTROLS</div>
        <div className="space-y-3">
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-xs" style={{ color: '#8ba8cc' }}>CFL Number</span>
              <span className="text-xs font-mono" style={{ color: '#00d4ff' }}>{cfl.toFixed(2)}</span>
            </div>
            <input type="range" className="af-slider w-full" min="0.1" max="2.0" step="0.05"
              value={cfl} onChange={e => setCfl(parseFloat(e.target.value))}
              aria-label="CFL number" />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-xs" style={{ color: '#8ba8cc' }}>Max Iterations</span>
              <span className="text-xs font-mono" style={{ color: '#00d4ff' }}>{maxIter}</span>
            </div>
            <input type="range" className="af-slider w-full" min="100" max="2000" step="50"
              value={maxIter} onChange={e => setMaxIter(parseInt(e.target.value))}
              aria-label="Max iterations" />
          </div>
        </div>
      </div>

      <button
        className="af-btn-primary w-full flex items-center justify-center gap-2"
        disabled
        title="No solver is attached in this build. Launching happens through the WP1/WP4 job path with a loopback runner — see docs/external-agent-run-status.md."
        style={{ opacity: 0.5, cursor: 'not-allowed' }}
      >
        <Play size={14} /> Launch CFD Simulation — unavailable in this build
      </button>
    </div>
  );
};

// ── Main CFD Agent Panel ───────────────────────────────────────────────────────
const CFDAgentPanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'convergence' | 'pressure' | 'mach' | 'pipeline' | 'config'>('mach');
  const [displayedData, setDisplayedData] = useState(CONVERGENCE_DATA.slice(0, 487));

  // Simulate live residual update (paused when the tab is hidden)
  useInterval(() => {
    setDisplayedData(prev => {
      if (prev.length >= CONVERGENCE_DATA.length) return prev;
      return [...prev, CONVERGENCE_DATA[prev.length]];
    });
  }, 80);

  const tabs = [
    { id: 'mach', label: 'Mach Field', icon: <Wind size={12} /> },
    { id: 'convergence', label: 'Convergence', icon: <Activity size={12} /> },
    { id: 'pressure', label: 'Pressure Dist.', icon: <BarChart2 size={12} /> },
    { id: 'pipeline', label: 'CFD Pipeline', icon: <Layers size={12} /> },
    { id: 'config', label: 'Solver Config', icon: <Settings size={12} /> },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold" style={{
            background: 'linear-gradient(135deg, #00ff88, #00d4ff)',
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
          }}>CFD Agent — Phase 2</h2>
          <p className="text-xs" style={{ color: '#7688a6' }}>
            Synthetic field · derived KPIs · no solver is attached — Phase 2 target, not a result
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ProvenanceChip source="simulated" detail="Mach field, residuals and convergence curve are generated fixtures. Replace in Phase 1 with solver output (history.csv + vtu slices)." />
          <span className="af-badge-info">DEMO DATA · NOT SOLVED</span>
          <span className="af-badge-info">
            FIXTURE · {displayedData.length} pts · no solve
          </span>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          {
            label: 'Recovery π (analytic, ramps)',
            value: `${(A.performance.totalPressureRecovery * 100).toFixed(1)}%`,
            target: '>85%',
            ok: A.performance.totalPressureRecovery >= 0.85,
            color: '#00ff88',
          },
          {
            label: 'Isolator Entry Mach',
            value: A.performance.isolatorMach.toFixed(2),
            target: '2.5–3.5',
            ok:
              A.performance.isolatorMach >= 2.5 && A.performance.isolatorMach <= 3.5,
            color: '#00d4ff',
          },
          {
            label: 'Capture Ratio',
            value: 'n/a',
            target: '>0.90 — needs CFD',
            ok: null as boolean | null,
            color: '#9f5ffb',
          },
          {
            label: 'Solver Residual',
            value: 'no run',
            target: '<1×10⁻⁵ — needs a solve',
            ok: null as boolean | null,
            color: '#ffaa00',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-3 rounded-xl"
            style={{ background: `${kpi.color}08`, border: `1px solid ${kpi.color}20` }}
          >
            <div className="text-xs mb-1" style={{ color: '#7688a6' }}>{kpi.label}</div>
            <div className="text-sm font-bold font-mono" style={{ color: kpi.color }}>{kpi.value}</div>
            <div
              className="text-xs mt-0.5"
              style={{ color: kpi.ok === null ? '#7688a6' : kpi.ok ? '#00ff88' : '#ffaa00', fontSize: '10px' }}
            >
              {kpi.ok === null ? '—' : kpi.ok ? '✓' : '⚠'} {kpi.target}
            </div>
          </div>
        ))}
      </div>

      {/* Main Panel */}
      <div className="af-glass-card overflow-hidden">
        <div className="flex border-b overflow-x-auto" style={{ borderColor: 'rgba(0,212,255,0.08)' }}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className="flex items-center gap-1.5 px-4 py-3 text-xs font-semibold transition-colors whitespace-nowrap"
              style={{
                color: activeTab === tab.id ? '#00d4ff' : '#7688a6',
                borderBottom: activeTab === tab.id ? '2px solid #00d4ff' : '2px solid transparent',
                background: activeTab === tab.id ? 'rgba(0,212,255,0.05)' : 'transparent',
              }}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        <div className="p-4">
          {/* ── Mach Field ── */}
          {activeTab === 'mach' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs" style={{ color: '#7688a6' }}>
                  Mach field · synthetic gradient at M∞={A.flight.mach.toFixed(1)} — station values below are derived
                </span>
              </div>
              <MachContourViz />
              <div className="grid grid-cols-3 gap-3 text-xs">
                {[
                  { label: 'Freestream M', value: A.flight.mach.toFixed(2), color: '#ff3b5c' },
                  ...A.performance.chain.steps.map((st, i) => ({
                    label: `After ramp ${i + 1}`,
                    value: st.shock.machDownstream.toFixed(2),
                    color: i === 0 ? '#ffaa00' : '#00ff88',
                  })),
                  { label: 'Isolator entry', value: A.performance.isolatorMach.toFixed(2), color: '#00d4ff' },
                  { label: 'Combustor entry', value: '—', color: '#9f5ffb' },
                  { label: 'Isolator exit', value: '—', color: '#0066ff' },
                ].map(item => (
                  <div key={item.label} className="flex items-center gap-2 p-2 rounded" style={{ background: 'rgba(0,0,0,0.3)' }}>
                    <div className="w-2 h-2 rounded-sm flex-shrink-0" style={{ background: item.color }} />
                    <div>
                      <div style={{ color: '#7688a6', fontSize: '10px' }}>{item.label}</div>
                      <div className="font-mono font-bold" style={{ color: item.color }}>M={item.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Convergence ── */}
          {activeTab === 'convergence' && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <ProvenanceChip
                  source="simulated"
                  detail="Pre-generated exponential-decay curve. No solver is running; this is a replay of a fixture."
                />
                <span className="text-xs" style={{ color: '#7688a6' }}>
                  Replayed residual history · step {displayedData.length} / 500 · not a live solve
                </span>
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={displayedData.filter((_, i) => i % 3 === 0)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,212,255,0.05)" />
                  <XAxis dataKey="iteration" stroke="#7688a6" tick={{ fontSize: 10 }} />
                  <YAxis scale="log" domain={['auto', 'auto']} stroke="#7688a6" tick={{ fontSize: 10 }} tickFormatter={v => v.toExponential(0)} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line type="monotone" dataKey="continuity" stroke="#ff3b5c" dot={false} strokeWidth={1.5} name="Continuity" />
                  <Line type="monotone" dataKey="momentum_x" stroke="#00d4ff" dot={false} strokeWidth={1.5} name="Momentum-X" />
                  <Line type="monotone" dataKey="energy" stroke="#ffaa00" dot={false} strokeWidth={1.5} name="Energy" />
                  <Line type="monotone" dataKey="k" stroke="#9f5ffb" dot={false} strokeWidth={1.5} name="k (TKE)" />
                  <Line type="monotone" dataKey="omega" stroke="#00ff88" dot={false} strokeWidth={1.5} name="ω (Specific diss.)" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* ── Pressure Dist ── */}
          {activeTab === 'pressure' && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <span className="text-xs" style={{ color: '#7688a6' }}>
                  Normalized wall pressure distribution along ramp · CFD vs. oblique shock theory
                </span>
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={PRESSURE_DISTRIBUTION}>
                  <defs>
                    <linearGradient id="pressGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00d4ff" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#00d4ff" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,212,255,0.05)" />
                  <XAxis dataKey="x" stroke="#7688a6" tick={{ fontSize: 10 }} label={{ value: 'x/L', position: 'insideBottomRight', fill: '#7688a6', fontSize: 10 }} />
                  <YAxis stroke="#7688a6" tick={{ fontSize: 10 }} label={{ value: 'P/P∞', angle: -90, position: 'insideLeft', fill: '#7688a6', fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: '#08101a', border: '1px solid rgba(0,212,255,0.15)', borderRadius: 8, fontSize: 11 }} />
                  <Area type="monotone" dataKey="p_p_inf" stroke="#00d4ff" fill="url(#pressGrad)" strokeWidth={2} name="P/P∞ (CFD)" />
                  <Line type="monotone" dataKey="cp" stroke="#ffaa00" strokeWidth={1.5} dot={false} name="Cp (theory)" />
                </AreaChart>
              </ResponsiveContainer>

              <div className="grid grid-cols-3 gap-3 mt-4">
                {[
                  { loc: 'Freestream', p: '1.00 p∞', cp: pressureCoefficient(1, A.flight.mach) },
                  ...A.performance.chain.steps.map((_st, i) => {
                    // p/p∞ after each shock, cumulative through the chain.
                    const p = A.performance.chain.steps
                      .slice(0, i + 1)
                      .reduce((acc, x) => acc * x.shock.pressureRatio, 1);
                    return {
                      loc: `After ramp ${i + 1}`,
                      p: `${p.toFixed(2)} p∞`,
                      cp: pressureCoefficient(p, A.flight.mach),
                    };
                  }),
                  {
                    loc: 'Isolator entry',
                    p: `${A.performance.pressureRatio.toFixed(2)} p∞`,
                    cp: pressureCoefficient(A.performance.pressureRatio, A.flight.mach),
                  },
                ].map(r => (
                  <div key={r.loc} className="p-2 rounded text-xs" style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(0,212,255,0.06)' }}>
                    <div style={{ color: '#7688a6', fontSize: '10px' }}>{r.loc}</div>
                    <div className="font-mono font-bold" style={{ color: '#00d4ff' }}>{r.p}</div>
                    <div className="font-mono" style={{ color: '#9f5ffb', fontSize: '10px' }}>
                      Cp={typeof r.cp === 'number' ? r.cp.toFixed(4) : r.cp}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── CFD Pipeline ── */}
          {activeTab === 'pipeline' && (
            <div className="space-y-3">
              <div className="text-xs px-1 pb-1" style={{ color: '#7688a6' }}>
                These stages have not run. No solver is attached to this panel; WP1 evidence is in
                docs/external-agent-run-status.md (residuals did not reach −8; physics NOT_RUN).
              </div>
              {CFD_AGENT_STEPS.map((step, i) => (
                <motion.div
                  key={step.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.08 }}
                  className="flex items-start gap-4 p-3 rounded-lg"
                  style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(0,212,255,0.06)' }}
                >
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
                    style={{ background: 'rgba(118,136,166,0.08)', border: '1px solid rgba(118,136,166,0.25)' }}
                  >
                    <Clock size={14} style={{ color: '#7688a6' }} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>{step.label}</span>
                      <span className="af-badge-info" style={{ background: 'rgba(118,136,166,0.12)', color: '#8ba8cc' }}>NOT RUN</span>
                    </div>
                    <div className="text-xs" style={{ color: '#7688a6' }}>{step.description}</div>
                    {step.output && (
                      <div className="mt-2 p-2 rounded text-xs font-mono"
                        style={{ background: 'rgba(0,0,0,0.4)', color: '#8ba8cc', borderLeft: '2px solid #7688a6' }}>
                        {step.output}
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {/* ── Solver Config ── */}
          {activeTab === 'config' && <SolverConfigPanel />}
        </div>
      </div>

      {/* Bottom: Post-processing results */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="af-glass-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Activity size={13} style={{ color: '#00d4ff' }} />
            <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>Shock Structure Analysis</span>
          </div>
          <div className="space-y-2 text-xs">
            {A.performance.chain.steps.map((st, i) => (
              <div key={i} className="flex items-center justify-between py-1 border-b"
                style={{ borderColor: 'rgba(0,212,255,0.05)' }}>
                <span style={{ color: '#8ba8cc' }}>Shock {i + 1} angle β{i === 0 ? '₁' : '₂'}</span>
                <span className="font-mono" style={{ color: '#00d4ff' }} title="Analytic oblique-shock value, not a CFD measurement">{st.shock.betaDeg.toFixed(2)}°</span>
              </div>
            ))}
            <div className="pt-2" style={{ color: '#7688a6' }}>
              Separation location, normal-shock standoff and cowl alignment require an
              executed solver. None has run for this design — nothing is shown.
            </div>
          </div>
        </div>

        <div className="af-glass-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <BarChart2 size={13} style={{ color: '#9f5ffb' }} />
            <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>Mesh Quality Report</span>
          </div>
          <div className="space-y-2 text-xs">
            <p style={{ color: '#7688a6' }}>
              No inlet mesh exists for this design that this build can point at. Mesh quality
              (cell count, y⁺, orthogonality, aspect ratio, boundary-layer layers) must come
              from the mesher and the solver log — never typed into a UI fixture — so nothing
              is shown here. WP1 evidence: docs/external-agent-run-status.md.
            </p>
          </div>
        </div>

        <div className="af-glass-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <Download size={13} style={{ color: '#00ff88' }} />
            <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>CFD Export Package</span>
          </div>
          <div className="space-y-2">
            <p className="text-xs" style={{ color: '#7688a6' }}>
              No solver has run for this design, so there is no field output to export.
              Nothing is offered for download — an export control gates on signed, verified
              evidence, and none exists here. See docs/external-agent-run-status.md.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CFDAgentPanel;
