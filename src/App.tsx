import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import AeroForgeNavbar from './components/layout/AeroForgeNavbar';
import AeroForgeSidebar from './components/layout/AeroForgeSidebar';
import MissionControlDashboard from './components/dashboard/MissionControlDashboard';
import CADAgentPanel from './components/cad/CADAgentPanel';
import CFDAgentPanel from './components/cfd/CFDAgentPanel';
import GeometryEnginePanel from './components/geometry/GeometryEnginePanel';
import KnowledgeGraphPanel from './components/knowledge/KnowledgeGraphPanel';
import ValidationEnginePanel from './components/validation/ValidationEnginePanel';
import OptimizationPanel from './components/optimization/OptimizationPanel';
import ExportHandoffPanel from './components/export/ExportHandoffPanel';
import type { AppSection } from './types/aeroforge';
import { DemoBanner, ProvenanceChip, type DataSource } from './components/common/Provenance';
import { WedgeVerificationPanel } from './components/phase1/WedgeVerificationPanel';
import { ExportControlPanel } from './components/phase1/ExportControlPanel';

// Every routed panel must declare a provenance state and explanation. This
// exhaustive map makes adding a new AppSection without an explicit source a
// TypeScript error; the chip is rendered consistently above the panel content.
const PANEL_PROVENANCE: Record<AppSection, { source: DataSource; detail: string }> = {
  dashboard: {
    source: 'unavailable',
    detail: 'Dashboard shows explicit unavailable states; no runtime telemetry or session backend is connected.',
  },
  'phase1-wedge': {
    source: 'mixed',
    detail: 'The browser Euler wedge solve is computed when run; exact comparison values are derived. A separate first-order SU2 inlet run reached its residual target and passed restart topology, but the exploratory shock scan misses 2% and this UI does not attach solver outputs.',
  },
  'cad-agent': {
    source: 'mixed',
    detail: 'Engineering KPIs are derived from tested physics; CAD geometry and agent activity are illustrative. No CAD kernel or LLM is connected.',
  },
  'cfd-agent': {
    source: 'mixed',
    detail: 'Some inlet KPIs are derived; CFD fields, residuals and convergence displays are simulated. No external CFD solver is connected.',
  },
  'geometry-engine': {
    source: 'simulated',
    detail: 'Geometry controls and tool labels are a UI preview; this panel does not invoke a production CAD kernel.',
  },
  'knowledge-graph': {
    source: 'simulated',
    detail: 'Knowledge examples are local demo content; no graph or retrieval backend is connected.',
  },
  validation: {
    source: 'evaluated',
    detail: 'Some checks evaluate derived engineering values; standards labels are previews and are not a standards-compliance determination.',
  },
  optimization: {
    source: 'simulated',
    detail: 'Optimization activity is a deterministic demo; it does not run an optimizer against a solver.',
  },
  export: {
    source: 'mixed',
    detail: 'The Phase 4 policy preview runs local demonstration rules with illustrative thresholds; the adjacent handoff panel disables its download actions until a real export pipeline is attached.',
  },
};

// ── Section Renderer ───────────────────────────────────────────────────────────
const SectionRenderer: React.FC<{
  section: AppSection;
  onNavigate: (s: AppSection) => void;
}> = ({ section, onNavigate }) => {
  const sections: Record<AppSection, React.ReactNode> = {
    dashboard: <MissionControlDashboard onNavigate={onNavigate} />,
    'phase1-wedge': <WedgeVerificationPanel />,
    'cad-agent': <CADAgentPanel />,
    'cfd-agent': <CFDAgentPanel />,
    'geometry-engine': <GeometryEnginePanel />,
    'knowledge-graph': <KnowledgeGraphPanel />,
    validation: <ValidationEnginePanel />,
    optimization: <OptimizationPanel />,
    export: (
      <div className="space-y-4">
        <ExportControlPanel />
        <ExportHandoffPanel />
      </div>
    ),
  };

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={section}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.25 }}
      >
        <div className="mb-3 flex justify-end" data-testid="panel-provenance">
          <ProvenanceChip
            source={PANEL_PROVENANCE[section].source}
            detail={PANEL_PROVENANCE[section].detail}
          />
        </div>
        {sections[section]}
      </motion.div>
    </AnimatePresence>
  );
};

// ── Main App ───────────────────────────────────────────────────────────────────
const App: React.FC = () => {
  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');

  return (
    <>
      {/* Main application */}
        <div className="min-h-screen af-grid-bg" style={{ background: '#050810' }}>
          {/* Navbar */}
          <AeroForgeNavbar activeSection={activeSection} />

          {/* Sidebar */}
          <AeroForgeSidebar
            activeSection={activeSection}
            onSectionChange={setActiveSection}
          />

          {/* Main content */}
          <main
            className="pt-14 pl-56"
            style={{ minHeight: '100vh' }}
          >
            <DemoBanner />
            <div className="p-5">
              <SectionRenderer
                section={activeSection}
                onNavigate={setActiveSection}
              />
            </div>
          </main>

          {/* Ambient background effects */}
          <div
            className="fixed inset-0 pointer-events-none"
            style={{ zIndex: -1 }}
          >
            {/* Top-left glow */}
            <div
              className="absolute w-96 h-96 rounded-full opacity-5"
              style={{
                background: 'radial-gradient(circle, #00d4ff, transparent)',
                top: '-100px',
                left: '100px',
              }}
            />
            {/* Bottom-right glow */}
            <div
              className="absolute w-80 h-80 rounded-full opacity-5"
              style={{
                background: 'radial-gradient(circle, #7c3aed, transparent)',
                bottom: '0',
                right: '0',
              }}
            />
          </div>
        </div>
    </>
  );
};

export default App;
