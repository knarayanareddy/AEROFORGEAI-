import React from 'react';
import { motion } from 'framer-motion';
import { Activity, LayoutDashboard, ShieldCheck } from 'lucide-react';
import type { AppSection } from '../../types/aeroforge';

interface AeroForgeSidebarProps {
  activeSection: AppSection;
  onSectionChange: (section: AppSection) => void;
  visibleSections?: readonly AppSection[];
}

const ITEMS: Array<{ id: 'dashboard' | 'phase1-wedge'; label: string; sublabel: string; icon: React.ReactNode }> = [
  { id: 'dashboard', label: 'Mission Control', sublabel: 'Release overview', icon: <LayoutDashboard size={16} /> },
  { id: 'phase1-wedge', label: 'Wedge Verification', sublabel: 'Deterministic benchmark', icon: <Activity size={16} /> },
];

const AeroForgeSidebar: React.FC<AeroForgeSidebarProps> = ({ activeSection, onSectionChange }) => (
  <aside
    className="fixed left-0 top-14 bottom-0 w-56 flex flex-col z-40 overflow-y-auto"
    style={{ background: 'rgba(5, 8, 16, 0.98)', borderRight: '1px solid rgba(0, 212, 255, 0.08)' }}
  >
    <nav className="flex-1 px-2 py-1">
      <div className="af-section-label mt-2 mb-1 px-2">RELEASE</div>
      {ITEMS.map((item) => {
        const active = activeSection === item.id;
        return (
          <motion.button
            key={item.id}
            onClick={() => onSectionChange(item.id)}
            whileHover={{ x: 2 }}
            whileTap={{ scale: 0.98 }}
            className="w-full text-left mb-0.5"
          >
            <div
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg transition-all duration-200"
              style={{
                background: active ? 'rgba(0, 212, 255, 0.08)' : 'transparent',
                border: `1px solid ${active ? 'rgba(0, 212, 255, 0.2)' : 'transparent'}`,
                color: active ? '#00d4ff' : '#8ba8cc',
              }}
            >
              <div style={{ color: active ? '#00d4ff' : '#7688a6', flexShrink: 0 }}>{item.icon}</div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold truncate">{item.label}</div>
                <div className="text-xs truncate" style={{ color: '#5b6580', fontSize: 10 }}>{item.sublabel}</div>
              </div>
              {active && <ShieldCheck size={13} style={{ color: '#00ff88', flexShrink: 0 }} />}
            </div>
          </motion.button>
        );
      })}
    </nav>
    <div className="mx-3 mb-3 p-3 rounded-lg" style={{ background: 'rgba(0, 255, 136, 0.06)', border: '1px solid rgba(0, 255, 136, 0.16)' }}>
      <div className="text-xs font-semibold" style={{ color: '#b8f7d7' }}>Validated wedge / Euler</div>
      <div className="text-xs mt-1" style={{ color: '#7688a6', lineHeight: 1.45 }}>
        Browser benchmark only. External services and persistent runtime data are not connected.
      </div>
    </div>
  </aside>
);

export default AeroForgeSidebar;
