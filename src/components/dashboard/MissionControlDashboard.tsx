import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity, Database, Shield, Share2,
  GitBranch, CheckCircle, Zap, BarChart2
} from 'lucide-react';
import { ProvenanceChip } from '../common/Provenance';
import { isProductionProfile } from '../../config/productionProfile';
import type { AppSection } from '../../types/aeroforge';

interface MissionControlDashboardProps {
  onNavigate: (section: AppSection) => void;
}

// Honest empty-state card. The prototype used to render fabricated counts here
// (seeded fixtures, fake trends). There is no telemetry store behind this
// build, so each card reports that plainly instead of inventing a number.
const UnavailableCard: React.FC<{
  label: string;
  detail: string;
  icon: React.ReactNode;
  color: string;
  onClick?: () => void;
}> = ({ label, detail, icon, color, onClick }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    onClick={onClick}
    onKeyDown={e => {
      if (onClick && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onClick();
      }
    }}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    className="af-glass-card p-4 relative overflow-hidden"
    style={{ borderColor: `${color}22` }}
  >
    <div className="absolute top-0 right-0 w-20 h-20 opacity-5 rounded-full"
      style={{ background: color, transform: 'translate(30%, -30%)' }} />
    <div className="flex items-center justify-between mb-3">
      <div className="p-2 rounded-lg" style={{ background: `${color}15`, color }}>
        {icon}
      </div>
      <ProvenanceChip source="unavailable" detail={detail} className="ml-2" />
    </div>
    <div className="text-xl font-bold" style={{ color: '#5b6580' }} title={detail}>—</div>
    <div className="text-xs mt-1" style={{ color: '#7688a6' }}>{label}</div>
  </motion.div>
);

// No pipeline runs in this build. The prototype used to replay a scripted
// 8-stage "Active Pipeline" with per-stage timings; none of it executed.
const PipelineStatusWidget: React.FC<{ onNavigate: (s: AppSection) => void }> = ({ onNavigate }) => (
  <div className="af-glass-card p-4">
    <div className="flex items-center justify-between mb-4">
      <div className="flex items-center gap-2">
        <GitBranch size={14} style={{ color: '#00d4ff' }} />
        <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Pipeline</span>
      </div>
      <button onClick={() => onNavigate('phase1-wedge')} className="text-xs" style={{ color: '#00d4ff' }}>
        Open verification →
      </button>
    </div>
    <div className="text-xs" style={{ color: '#7688a6' }}>
      No pipeline has run in this build. Jobs are submitted through the WP3 job
      panel only when a loopback runner is attached; otherwise they remain
      SCAFFOLD / NOT_RUN with an evidence record saying so. A completed run
      will list its stages and timings here — this build has none to list.
    </div>
  </div>
);

// No design store exists in this build — the prototype used to list fixture
// "validated" designs that never ran anything, which claimed a capability
// this repo does not have. The panel states plainly that nothing is stored.
const RecentDesigns: React.FC<{ onNavigate: (s: AppSection) => void }> = ({ onNavigate }) => (
  <div className="af-glass-card p-4">
    <div className="flex items-center justify-between mb-4">
      <div className="flex items-center gap-2">
        <Database size={14} style={{ color: '#00d4ff' }} />
        <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Design Library</span>
        <ProvenanceChip source="unavailable" detail="No design store or CEP record backend is attached; no design has been generated, saved or validated." className="ml-1" />
      </div>
      <button onClick={() => onNavigate('geometry-engine')} className="text-xs" style={{ color: '#00d4ff' }}>
        Geometry →
      </button>
    </div>
    <div className="text-xs" style={{ color: '#7688a6' }}>
      No designs are stored in this build. Nothing has been generated, saved,
      or validated, so there is no library to browse. Stored designs will
      appear here once the CEP persistence path is attached and a run has
      produced one — not before.
    </div>
  </div>
);

// No telemetry backend is attached to this build, so the panel says so rather
// than animating seeded numbers that look measured.
const LiveTelemetry: React.FC = () => (
  <div className="af-glass-card p-4">
    <div className="flex items-center gap-2 mb-4">
      <Activity size={14} style={{ color: '#00d4ff' }} />
      <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>System Telemetry</span>
      <ProvenanceChip
        source="unavailable"
        detail="No telemetry backend is connected. CPU/GPU/memory/network are not measured and are not shown."
        className="ml-2"
      />
    </div>

    <div className="text-xs" style={{ color: '#7688a6' }}>
      Nothing is measured by this build. CPU, GPU, memory, network I/O, solver
      iterations, residuals and model tokens would all require a running
      backend that does not exist here — no bars are drawn for them.
    </div>

    <div className="af-separator my-3" />

    <div className="grid grid-cols-2 gap-3">
      <div className="p-2 rounded-lg" style={{ background: 'rgba(0,212,255,0.05)' }}>
        <div className="text-xs" style={{ color: '#7688a6' }}>Solver Iter.</div>
        <div className="text-sm font-mono font-bold" style={{ color: '#5b6580' }} title="No solver is attached to this build">
          no solver
        </div>
      </div>
      <div className="p-2 rounded-lg" style={{ background: 'rgba(0,255,136,0.05)' }}>
        <div className="text-xs" style={{ color: '#7688a6' }}>Residual</div>
        <div className="text-sm font-mono font-bold" style={{ color: '#5b6580' }} title="No solve has run, so no residual exists">
          n/a
        </div>
      </div>
      <div className="p-2 rounded-lg" style={{ background: 'rgba(124,58,237,0.05)' }}>
        <div className="text-xs" style={{ color: '#7688a6' }}>Network I/O</div>
        <div className="text-sm font-mono font-bold" style={{ color: '#5b6580' }} title="No runtime backend is connected">
          not measured
        </div>
      </div>
      <div className="p-2 rounded-lg" style={{ background: 'rgba(255,170,0,0.05)' }}>
        <div className="text-xs" style={{ color: '#7688a6' }}>LLM Tokens</div>
        <div className="text-sm font-mono font-bold" style={{ color: '#5b6580' }} title="No model is called by this build">
          none
        </div>
      </div>
    </div>
  </div>
);

// Autonomy level selector
const AutonomySelector: React.FC = () => {
  const [selected, setSelected] = useState(2);
  const levels = [
    { id: 0, label: 'COPILOT', desc: 'AI suggests only' },
    { id: 1, label: 'ASSISTED', desc: 'AI generates, you review each step' },
    { id: 2, label: 'SUPERVISED', desc: 'AI runs full pipeline, you review output' },
    { id: 3, label: 'AUTONOMOUS', desc: 'AI runs full loop, flags anomalies' },
    { id: 4, label: 'FULL AUTO', desc: 'End-to-end with logging only' },
  ];
  const colors = ['#00ff88', '#00d4ff', '#0066ff', '#7c3aed', '#ff6b2b'];

  return (
    <div className="af-glass-card p-4">
      <div className="flex items-center gap-2 mb-4">
        <Zap size={14} style={{ color: '#9f5ffb' }} />
        <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Autonomy Level</span>
      </div>
      <div className="space-y-1.5">
        {levels.map((l) => (
          <button
            key={l.id}
            onClick={() => setSelected(l.id)}
            className="w-full flex items-center gap-3 p-2.5 rounded-lg transition-all text-left"
            style={{
              background: selected === l.id ? `${colors[l.id]}12` : 'rgba(0,0,0,0.2)',
              border: `1px solid ${selected === l.id ? `${colors[l.id]}30` : 'transparent'}`,
            }}
          >
            <div
              className="w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
              style={{
                background: selected === l.id ? colors[l.id] : 'rgba(255,255,255,0.05)',
                color: selected === l.id ? '#000' : '#7688a6',
              }}
            >
              {l.id}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold" style={{ color: selected === l.id ? colors[l.id] : '#8ba8cc' }}>
                {l.label}
              </div>
              <div className="text-xs truncate" style={{ color: '#7688a6', fontSize: '10px' }}>{l.desc}</div>
            </div>
            {selected === l.id && (
              <CheckCircle size={12} style={{ color: colors[l.id], flexShrink: 0 }} />
            )}
          </button>
        ))}
      </div>
    </div>
  );
};

const MissionControlDashboard: React.FC<MissionControlDashboardProps> = ({ onNavigate }) => {
  return (
    <div className="space-y-6">
      {/* ── Hero Banner ─────────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl p-6"
        style={{
          background: 'linear-gradient(135deg, rgba(0,212,255,0.08) 0%, rgba(0,102,255,0.08) 50%, rgba(124,58,237,0.08) 100%)',
          border: '1px solid rgba(0, 212, 255, 0.15)',
        }}
      >
        {/* Background grid */}
        <div className="absolute inset-0 af-grid-bg opacity-40" />

        <div className="relative">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-2xl font-bold af-gradient-text">AeroForge AI</h1>
              <span className="af-badge-pass">v1.0.0-MVP</span>
            </div>
            <p className="text-sm mb-1" style={{ color: '#8ba8cc' }}>
              AI-Native Aerospace Design & Simulation Platform
            </p>
            <p className="text-xs" style={{ color: '#7688a6' }}>
              Natural Language → CAD Geometry → CFD Validation → Export
            </p>
          </div>

        </div>

        {/* Quick launch: external-engine demo panels are not advertised in the
            production profile. */}
        {!isProductionProfile && (
          <div className="relative flex flex-wrap gap-2 mt-4">
            {[
              { label: '▶ CAD Agent', color: '#00d4ff', section: 'cad-agent' as AppSection },
              { label: '⟳ CFD Agent', color: '#00ff88', section: 'cfd-agent' as AppSection },
              { label: '◈ Geometry', color: '#9f5ffb', section: 'geometry-engine' as AppSection },
              { label: '⬡ Knowledge Graph', color: '#ffaa00', section: 'knowledge-graph' as AppSection },
            ].map((btn) => (
              <button
                key={btn.label}
                onClick={() => onNavigate(btn.section)}
                className="text-xs font-semibold px-3 py-2 rounded-lg transition-all"
                style={{
                  background: `${btn.color}12`,
                  border: `1px solid ${btn.color}25`,
                  color: btn.color,
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = `${btn.color}22`;
                  (e.currentTarget as HTMLButtonElement).style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={e => {
                  (e.currentTarget as HTMLButtonElement).style.background = `${btn.color}12`;
                  (e.currentTarget as HTMLButtonElement).style.transform = 'none';
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>
        )}
      </motion.div>

      {/* ── Metric Cards — no backend, so no counts ───── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {!isProductionProfile && <>
          <UnavailableCard
            label="Knowledge Graph Nodes"
            detail="No knowledge-graph backend is connected; there is nothing to count."
            icon={<Database size={16} />}
            color="#00d4ff"
            onClick={() => onNavigate('knowledge-graph')}
          />
          <UnavailableCard
            label="Graph Edges"
            detail="No knowledge-graph backend is connected; there is nothing to count."
            icon={<Share2 size={16} />}
            color="#0066ff"
            onClick={() => onNavigate('knowledge-graph')}
          />
          <UnavailableCard
            label="AIAA Papers Indexed"
            detail="No literature-indexing backend is connected; nothing has been indexed."
            icon={<BarChart2 size={16} />}
            color="#9f5ffb"
            onClick={() => onNavigate('knowledge-graph')}
          />
        </>}
        <UnavailableCard
          label="Validation Checks Run"
          detail="No validation run history is persisted; checks execute on demand in the Wedge Verification panel only."
          icon={<Shield size={16} />}
          color="#00ff88"
          onClick={() => onNavigate('phase1-wedge')}
        />
      </div>

      {/* ── Main Grid ───────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left: Pipeline + Recent */}
        <div className="lg:col-span-2 space-y-4">
          <PipelineStatusWidget onNavigate={onNavigate} />
          {!isProductionProfile && <RecentDesigns onNavigate={onNavigate} />}
        </div>

        {/* Right: telemetry is unavailable without a backend; autonomy controls
            are kept only in the extended demo profile. */}
        <div className="space-y-4">
          {!isProductionProfile && <LiveTelemetry />}
          {!isProductionProfile && <AutonomySelector />}
          {isProductionProfile && (
            <div className="af-glass-card p-4">
              <ProvenanceChip source="unavailable" detail="No runtime telemetry backend is connected." />
              <p className="mt-3 text-xs" style={{ color: '#7688a6', lineHeight: 1.6 }}>
                Runtime telemetry is not part of this browser-only release. Run-level evidence is retained only by the external gated runner when that infrastructure is supplied.
              </p>
            </div>
          )}
        </div>
      </div>

    </div>
  );
};

export default MissionControlDashboard;
