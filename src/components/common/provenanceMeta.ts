// Provenance vocabulary — kept in its own module so the component file only
// exports components (react-refresh requirement).

export type DataSource =
  /** Computed from exact relations with tests behind it (oblique shock, ISA). */
  | 'derived'
  /** Static fixtures / timers. Constant, reproducible, not a result. */
  | 'simulated'
  /** Must come from a solver or a measured part; nothing has run yet. */
  | 'unavailable'
  /** Written/prepared for an external tool but not executed by that tool. */
  | 'scaffold'
  /** A panel intentionally combines more than one provenance category. */
  | 'mixed'
  /** Output produced by an actually executed solver or geometry worker. */
  | 'solved'
  /** Deterministic software rule evaluation; authority of the rules is separate. */
  | 'evaluated';

interface SourceMeta {
  label: string;
  title: string;
  color: string;
  background: string;
  border: string;
}

export const SOURCE_META: Record<DataSource, SourceMeta> = {
  solved: {
    label: 'SOLVED',
    title: 'Produced by an actually executed solver or geometry worker. This does not by itself establish design validation.',
    color: '#00ff88',
    background: 'rgba(0,255,136,0.08)',
    border: 'rgba(0,255,136,0.25)',
  },
  evaluated: {
    label: 'EVALUATED',
    title: 'Computed by deterministic software rules. The authority and applicability of those rules must be established separately.',
    color: '#f0abfc',
    background: 'rgba(232,121,249,0.08)',
    border: 'rgba(232,121,249,0.25)',
  },
  derived: {
    label: 'DERIVED',
    title:
      'Computed from exact physics (oblique-shock, ISA, material allowables) with unit tests. Reproducible.',
    color: '#00d4ff',
    background: 'rgba(0,212,255,0.08)',
    border: 'rgba(0,212,255,0.25)',
  },
  simulated: {
    label: 'SIMULATED',
    title:
      'Fixture or timer. Deterministic and seeded, but not a result of any computation about this design.',
    color: '#ffaa00',
    background: 'rgba(255,170,0,0.08)',
    border: 'rgba(255,170,0,0.25)',
  },
  unavailable: {
    label: 'UNAVAILABLE',
    title:
      'Requires a solver or a physical measurement. Reporting it as a value would be fabrication.',
    color: '#8ba8cc',
    background: 'rgba(139,168,204,0.08)',
    border: 'rgba(139,168,204,0.25)',
  },
  scaffold: {
    label: 'SCAFFOLD',
    title: 'Prepared for an external tool, but not executed or validated by that tool.',
    color: '#cbd5e1',
    background: 'rgba(203,213,225,0.07)',
    border: 'rgba(203,213,225,0.22)',
  },
  mixed: {
    label: 'MIXED SOURCES',
    title: 'This panel combines values with different provenance; inspect the details before relying on any one value.',
    color: '#c4b5fd',
    background: 'rgba(167,139,250,0.08)',
    border: 'rgba(167,139,250,0.25)',
  },
};

