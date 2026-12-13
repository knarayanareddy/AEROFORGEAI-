import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useInterval } from '../../utils/hooks';

interface AeroForgeNavbarProps {
  activeSection: string;
}

const AeroForgeNavbar: React.FC<AeroForgeNavbarProps> = ({ activeSection }) => {
  const [time, setTime] = useState(new Date());
  useInterval(() => setTime(new Date()), 1000);

  const sectionLabels: Record<string, string> = {
    dashboard: 'Mission Control',
    'phase1-wedge': 'Wedge Verification',
  };

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 h-14"
      style={{
        background: 'rgba(5, 8, 16, 0.95)',
        borderBottom: '1px solid rgba(0, 212, 255, 0.1)',
        backdropFilter: 'blur(20px)',
      }}
    >
      <div className="flex items-center justify-between h-full px-4">
        <div className="flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{
              background: 'linear-gradient(135deg, #00d4ff, #0066ff)',
              boxShadow: '0 0 16px rgba(0, 212, 255, 0.4)',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="white">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="white" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <div
              className="text-sm font-bold tracking-wide"
              style={{
                background: 'linear-gradient(135deg, #00d4ff, #0066ff)',
                WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
              }}
            >
              AEROFORGE AI
            </div>
            <div className="text-xs" style={{ color: '#7688a6', marginTop: '-2px' }}>
              Validated wedge / Euler release
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-medium" style={{ color: '#7688a6' }}>Release</span>
          <ChevronDown size={12} style={{ color: '#7688a6', transform: 'rotate(-90deg)' }} />
          <span
            className="text-xs font-semibold px-2 py-1 rounded"
            style={{ color: '#00d4ff', background: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
          >
            {sectionLabels[activeSection] || 'Mission Control'}
          </span>
        </div>

        <div className="hidden lg:block text-xs font-mono" style={{ color: '#7688a6' }}>
          {time.toUTCString().slice(17, 25)} UTC
        </div>
      </div>
    </header>
  );
};

export default AeroForgeNavbar;
