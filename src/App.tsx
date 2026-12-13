import React, { Suspense, lazy, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import AeroForgeNavbar from '@aeroforge-navbar';
import AeroForgeSidebar from '@aeroforge-sidebar';
import MissionControlDashboard from '@aeroforge-dashboard';
import type { AppSection } from './types/aeroforge';
import { ProvenanceChip, type DataSource } from '@aeroforge-provenance';
import { ProfileBanner } from '@aeroforge-profile-banner';
import { WedgeVerificationPanel } from '@aeroforge-wedge';
import { isAllowedInProfile, isProductionProfile, PRODUCTION_SECTIONS } from './config/productionProfile';

// The demo entrypoint keeps the extended surface lazy. The production entrypoint
// selected by main.tsx does not import this module or any extended panel code.
const DemoSectionRenderer = lazy(() => import('@aeroforge-demo-sections').then((module) => ({ default: module.DemoSectionRenderer })));

type CoreSection = 'dashboard' | 'phase1-wedge';

const CORE_PROVENANCE: Record<CoreSection, { source: DataSource; detail: string }> = {
  dashboard: {
    source: 'unavailable',
    detail: 'Dashboard shows explicit unavailable states; no runtime telemetry or session backend is connected.',
  },
  'phase1-wedge': isProductionProfile
    ? {
        source: 'solved',
        detail: 'This production profile runs only the deterministic browser Euler wedge solver and compares its output with exact oblique-shock theory. It is a validated benchmark capability, not an external CFD or certification result.',
      }
    : {
        source: 'mixed',
        detail: 'The browser Euler wedge solve is computed when run; exact comparison values are derived. External-engine panels remain demo/scaffold and are not attached to this browser result.',
      },
};

const UnavailableSection: React.FC = () => (
  <div className="af-glass-card p-5" role="status">
    <ProvenanceChip
      source="unavailable"
      detail="This capability is excluded from the production profile until its external service, provenance, and validation gates are complete."
    />
    <h2 className="mt-3 text-lg font-semibold" style={{ color: '#e8f4ff' }}>Capability unavailable in this release</h2>
    <p className="mt-2 text-xs" style={{ color: '#8ba8cc', lineHeight: 1.6 }}>
      The production scope is {PRODUCTION_SECTIONS.join(' and ')}. This panel remains available only in the extended demo profile and cannot be used as an engineering result.
    </p>
  </div>
);

const SectionRenderer: React.FC<{
  section: AppSection;
  onNavigate: (section: AppSection) => void;
}> = ({ section, onNavigate }) => {
  const allowed = isAllowedInProfile(section);
  const isCore = section === 'dashboard' || section === 'phase1-wedge';
  const coreContent = section === 'dashboard'
    ? <MissionControlDashboard onNavigate={onNavigate} />
    : <WedgeVerificationPanel />;
  const content = !allowed
    ? <UnavailableSection />
    : isCore
      ? coreContent
      : (
        <Suspense fallback={<div className="af-glass-card p-4 text-xs" style={{ color: '#8ba8cc' }}>Loading panel…</div>}>
          <DemoSectionRenderer section={section as Exclude<AppSection, CoreSection>} />
        </Suspense>
      );
  const provenance = isCore ? CORE_PROVENANCE[section as CoreSection] : undefined;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={section}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.25 }}
      >
        {provenance && (
          <div className="mb-3 flex justify-end" data-testid="panel-provenance">
            <ProvenanceChip
              source={allowed ? provenance.source : 'unavailable'}
              detail={allowed ? provenance.detail : 'This panel is not part of the production profile.'}
            />
          </div>
        )}
        {content}
      </motion.div>
    </AnimatePresence>
  );
};

const App: React.FC = () => {
  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const navigate = (section: AppSection) => {
    if (isAllowedInProfile(section)) setActiveSection(section);
  };

  return (
    <div className="min-h-screen af-grid-bg" style={{ background: '#050810' }}>
      <AeroForgeNavbar activeSection={activeSection} />
      <AeroForgeSidebar
        activeSection={activeSection}
        onSectionChange={navigate}
        visibleSections={isProductionProfile ? PRODUCTION_SECTIONS : undefined}
      />
      <main className="pt-14 pl-56" style={{ minHeight: '100vh' }}>
        <ProfileBanner />
        <div className="p-5">
          <SectionRenderer section={activeSection} onNavigate={navigate} />
        </div>
      </main>
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: -1 }}>
        <div className="absolute w-96 h-96 rounded-full opacity-5" style={{ background: 'radial-gradient(circle, #00d4ff, transparent)', top: '-100px', left: '100px' }} />
        <div className="absolute w-80 h-80 rounded-full opacity-5" style={{ background: 'radial-gradient(circle, #7c3aed, transparent)', bottom: '0', right: '0' }} />
      </div>
    </div>
  );
};

export default App;
