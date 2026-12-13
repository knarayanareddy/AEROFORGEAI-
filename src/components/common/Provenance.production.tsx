import React from 'react';
import type { DataSource } from './provenanceMeta';

export type { DataSource } from './provenanceMeta';

type SupportedSource = 'solved' | 'derived' | 'unavailable' | 'mixed' | 'evaluated';

const SOURCE_META: Record<SupportedSource, {
  label: string;
  title: string;
  color: string;
  background: string;
  border: string;
}> = {
  solved: {
    label: 'SOLVED',
    title: 'Produced by the deterministic browser benchmark solver; this does not establish certification.',
    color: '#00ff88',
    background: 'rgba(0,255,136,0.08)',
    border: 'rgba(0,255,136,0.25)',
  },
  derived: {
    label: 'DERIVED',
    title: 'Computed from the exact comparison relation used by the benchmark.',
    color: '#00d4ff',
    background: 'rgba(0,212,255,0.08)',
    border: 'rgba(0,212,255,0.25)',
  },
  unavailable: {
    label: 'UNAVAILABLE',
    title: 'No connected service or measurement is available for this value.',
    color: '#8ba8cc',
    background: 'rgba(139,168,204,0.08)',
    border: 'rgba(139,168,204,0.25)',
  },
  mixed: {
    label: 'MIXED SOURCES',
    title: 'Inspect the detail before relying on any individual value.',
    color: '#c4b5fd',
    background: 'rgba(167,139,250,0.08)',
    border: 'rgba(167,139,250,0.25)',
  },
  evaluated: {
    label: 'EVALUATED',
    title: 'Computed by a deterministic software rule.',
    color: '#f0abfc',
    background: 'rgba(232,121,249,0.08)',
    border: 'rgba(232,121,249,0.25)',
  },
};

export const ProvenanceChip: React.FC<{
  source: DataSource;
  detail?: string;
  className?: string;
}> = ({ source, detail, className }) => {
  const meta = SOURCE_META[source as SupportedSource] ?? SOURCE_META.unavailable;
  return (
    <span
      className={className}
      title={detail ?? meta.title}
      aria-label={`${meta.label}: ${detail ?? meta.title}`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 6px',
        borderRadius: 4, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: meta.color,
        background: meta.background, border: `1px solid ${meta.border}`, whiteSpace: 'nowrap',
        cursor: 'help',
      }}
    >
      {meta.label}
    </span>
  );
};
