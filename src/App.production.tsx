import React, { useState } from 'react';
import AeroForgeNavbar from '@aeroforge-navbar';
import AeroForgeSidebar from '@aeroforge-sidebar';
import MissionControlDashboard from '@aeroforge-dashboard';
import { ProfileBanner } from '@aeroforge-profile-banner';
import { ProvenanceChip, type DataSource } from '@aeroforge-provenance';
import { WedgeVerificationPanel } from '@aeroforge-wedge';
import type { AppSection } from './types/aeroforge';

const CORE_SECTIONS = ['dashboard', 'phase1-wedge'] as const;
type CoreSection = (typeof CORE_SECTIONS)[number];

const PROVENANCE: Record<CoreSection, { source: DataSource; detail: string }> = {
  dashboard: {
    source: 'unavailable',
    detail: 'No runtime service or persistent session backend is connected to this browser release.',
  },
  'phase1-wedge': {
    source: 'solved',
    detail: 'The deterministic browser benchmark solver runs on demand and is compared with exact oblique-shock theory. It is not a measured or externally hosted result.',
  },
};

const App: React.FC = () => {
  const [activeSection, setActiveSection] = useState<CoreSection>('dashboard');
  const navigate = (section: AppSection) => {
    if ((CORE_SECTIONS as readonly string[]).includes(section)) setActiveSection(section as CoreSection);
  };

  return (
    <div className="min-h-screen af-grid-bg" style={{ background: '#050810' }}>
      <AeroForgeNavbar activeSection={activeSection} />
      <AeroForgeSidebar activeSection={activeSection} onSectionChange={navigate} />
      <main className="pt-14 pl-56" style={{ minHeight: '100vh' }}>
        <ProfileBanner />
        <div className="p-5">
          <div className="mb-3 flex justify-end" data-testid="panel-provenance">
            <ProvenanceChip source={PROVENANCE[activeSection].source} detail={PROVENANCE[activeSection].detail} />
          </div>
          {activeSection === 'dashboard' ? <MissionControlDashboard onNavigate={navigate} /> : <WedgeVerificationPanel />}
        </div>
      </main>
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: -1 }}>
        <div className="absolute w-96 h-96 rounded-full opacity-5" style={{ background: 'radial-gradient(circle, #00d4ff, transparent)', top: '-100px', left: '100px' }} />
        <div className="absolute w-80 h-80 rounded-full opacity-5" style={{ background: 'radial-gradient(circle, #00ff88, transparent)', bottom: '0', right: '0' }} />
      </div>
    </div>
  );
};

export default App;
