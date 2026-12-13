import React from 'react';

export const ProfileBanner: React.FC = () => {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div
      style={{
        background: 'linear-gradient(90deg, rgba(255,170,0,0.14), rgba(255,107,43,0.10))',
        borderBottom: '1px solid rgba(255,170,0,0.30)',
        color: '#ffd27a', fontSize: 11.5, lineHeight: 1.5, padding: '5px 14px',
        display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'center', cursor: 'pointer',
      }}
      onClick={() => setExpanded((value) => !value)}
      role="note"
      aria-label="Demo mode notice"
    >
      <span style={{ fontWeight: 800, letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>DEMO MODE</span>
      <span style={{ color: '#e8c98a' }}>
        Physics values are <b style={{ color: '#ffd27a' }}>derived from exact relations</b> (oblique-shock, ISA, material allowables) and unit-tested. Nothing external is solved: no CAD kernel, mesher or CFD service is attached to this build.
        {expanded && <> Values marked <b>SIMULATED</b> are fixtures; values marked <b>UNAVAILABLE</b> require a solver or measurement.</>}
        {!expanded && <span style={{ opacity: 0.75 }}> · click for detail</span>}
      </span>
    </div>
  );
};
