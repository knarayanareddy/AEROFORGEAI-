import React from 'react';
import { ProvenanceChip } from '@aeroforge-provenance';
import type { AppSection } from '../../types/aeroforge';

export const DemoSectionRenderer: React.FC<{
  section: Exclude<AppSection, 'dashboard' | 'phase1-wedge'>;
}> = () => (
  <div className="af-glass-card p-5" role="status">
    <ProvenanceChip source="unavailable" detail="This capability is excluded from the production profile." />
    <h2 className="mt-3 text-lg font-semibold" style={{ color: '#e8f4ff' }}>Capability unavailable in this release</h2>
  </div>
);
