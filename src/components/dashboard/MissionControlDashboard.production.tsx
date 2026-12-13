import React from 'react';
import { motion } from 'framer-motion';
import { Activity, Archive, CheckCircle2, ShieldCheck } from 'lucide-react';
import { ProvenanceChip } from '@aeroforge-provenance';
import type { AppSection } from '../../types/aeroforge';

interface Props {
  onNavigate: (section: AppSection) => void;
}

const UnavailableCard: React.FC<{
  label: string;
  detail: string;
  icon: React.ReactNode;
  color: string;
}> = ({ label, detail, icon, color }) => (
  <div className="af-glass-card p-4" style={{ borderColor: `${color}22` }} title={detail}>
    <div className="flex items-center justify-between mb-3">
      <div className="p-2 rounded-lg" style={{ background: `${color}15`, color }}>{icon}</div>
      <ProvenanceChip source="unavailable" detail={detail} />
    </div>
    <div className="text-xl font-bold" style={{ color: '#5b6580' }}>—</div>
    <div className="text-xs mt-1" style={{ color: '#7688a6' }}>{label}</div>
  </div>
);

const MissionControlDashboard: React.FC<Props> = ({ onNavigate }) => (
  <div className="space-y-4">
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-2xl p-6"
      style={{ background: 'linear-gradient(135deg, rgba(0,212,255,0.08), rgba(0,102,255,0.08), rgba(0,255,136,0.06))', border: '1px solid rgba(0,212,255,0.15)' }}
    >
      <div className="absolute inset-0 af-grid-bg opacity-40" />
      <div className="relative">
        <div className="flex items-center gap-3 mb-2">
          <h1 className="text-2xl font-bold af-gradient-text">AeroForge AI</h1>
          <span className="af-badge-pass">validated-wedge-euler-v1</span>
        </div>
        <p className="text-sm mb-1" style={{ color: '#8ba8cc' }}>Deterministic engineering benchmark cockpit</p>
        <p className="text-xs" style={{ color: '#7688a6' }}>Inputs → Euler wedge solve → exact comparison → local artifacts</p>
        <button
          onClick={() => onNavigate('phase1-wedge')}
          className="mt-4 text-xs font-semibold px-3 py-2 rounded-lg"
          style={{ background: 'rgba(0,212,255,0.12)', border: '1px solid rgba(0,212,255,0.28)', color: '#00d4ff' }}
        >
          Open verification →
        </button>
      </div>
    </motion.div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <UnavailableCard label="Persisted runs" detail="No durable metadata service is connected in this browser release." icon={<Archive size={16} />} color="#00d4ff" />
      <UnavailableCard label="Runtime telemetry" detail="No runtime telemetry service is connected." icon={<Activity size={16} />} color="#0066ff" />
      <UnavailableCard label="Signed release records" detail="Release signing and external evidence storage are operator-managed and unavailable here." icon={<ShieldCheck size={16} />} color="#9f5ffb" />
      <div className="af-glass-card p-4" style={{ borderColor: 'rgba(0,255,136,0.20)' }}>
        <div className="flex items-center justify-between mb-3">
          <div className="p-2 rounded-lg" style={{ background: 'rgba(0,255,136,0.12)', color: '#00ff88' }}><CheckCircle2 size={16} /></div>
          <ProvenanceChip source="evaluated" detail="The release scope and artifact allowlist are checked by deterministic build-time policy." />
        </div>
        <div className="text-xl font-bold" style={{ color: '#00ff88' }}>PASS</div>
        <div className="text-xs mt-1" style={{ color: '#7688a6' }}>Scope policy</div>
      </div>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 af-glass-card p-4">
        <div className="flex items-center gap-2 mb-3"><CheckCircle2 size={14} style={{ color: '#00ff88' }} /><span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Release boundary</span></div>
        <p className="text-xs" style={{ color: '#7688a6', lineHeight: 1.65 }}>
          This build exposes one deterministic benchmark: a browser Euler wedge solve graded against exact oblique-shock theory. A completed run is a reproducible software result, not an external solver record, certification, or measured result.
        </p>
      </div>
      <div className="af-glass-card p-4">
        <div className="flex items-center gap-2 mb-3"><Activity size={14} style={{ color: '#00d4ff' }} /><span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Operational state</span></div>
        <ProvenanceChip source="unavailable" detail="No service backend is attached to this static release." />
        <p className="mt-3 text-xs" style={{ color: '#7688a6', lineHeight: 1.55 }}>Jobs, storage, identity, telemetry and external evidence are not connected.</p>
      </div>
    </div>
  </div>
);

export default MissionControlDashboard;
