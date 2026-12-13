import React from 'react';

export const ProfileBanner: React.FC = () => {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div
      style={{
        background: 'linear-gradient(90deg, rgba(0,255,136,0.10), rgba(0,212,255,0.08))',
        borderBottom: '1px solid rgba(0,255,136,0.25)',
        color: '#b8f7d7', fontSize: 11.5, lineHeight: 1.5, padding: '5px 14px',
        display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'center', cursor: 'pointer',
      }}
      onClick={() => setExpanded((value) => !value)}
      role="note"
      aria-label="Production scope notice"
    >
      <span style={{ fontWeight: 800, letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>PRODUCTION SCOPE</span>
      <span style={{ color: '#c8e9d8' }}>
        <b style={{ color: '#b8f7d7' }}>Validated wedge / Euler only</b>. This release computes a deterministic browser solve and compares it with exact oblique-shock theory. It does not claim external CFD, CAD-kernel execution, FEA, or multi-tenant service capability.
        {expanded && <> Scope identifier: <code>validated-wedge-euler-v1</code>. External-engine jobs and extended panels are excluded from this profile.</>}
        {!expanded && <span style={{ opacity: 0.75 }}> · click for detail</span>}
      </span>
    </div>
  );
};
