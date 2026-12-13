// Provenance labelling: every panel must say where its numbers came from.
//
// Phase 0 of the pathway (docs/pathway-forward.md §5) makes one requirement of
// the UI above all others: a reviewer must be able to tell, in one glance,
// whether a number was SOLVED, DERIVED from physics, SIMULATED, or typed in by
// hand. This module is the single vocabulary for that, plus the banner that
// appears while the app is still a demo.

import React from 'react';
import { SOURCE_META, type DataSource } from './provenanceMeta';

export type { DataSource } from './provenanceMeta';

/** Small pill that labels the provenance of a number or a panel. */
export const ProvenanceChip: React.FC<{
  source: DataSource;
  detail?: string;
  className?: string;
}> = ({ source, detail, className }) => {
  const m = SOURCE_META[source];
  return (
    <span
      className={className}
      title={detail ?? m.title}
      aria-label={`${m.label}: ${detail ?? m.title}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '1px 6px',
        borderRadius: 4,
        fontSize: 9.5,
        fontWeight: 700,
        letterSpacing: '0.04em',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        color: m.color,
        background: m.background,
        border: `1px solid ${m.border}`,
        whiteSpace: 'nowrap',
        cursor: 'help',
      }}
    >
      {m.label}
    </span>
  );
};
