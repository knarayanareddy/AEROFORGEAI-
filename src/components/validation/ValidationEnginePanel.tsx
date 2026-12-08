import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { CheckSquare, Shield, AlertTriangle, CheckCircle, XCircle, TrendingUp, BookOpen } from 'lucide-react';
import { SCRAMJET_INLET_VALIDATION, SCRAMJET_INLET_PHYSICS } from '../../data/aeroforgeSimulationData';

const COMPLIANCE_MATRIX = [
  { standard: 'AIAA-2004-3351', domain: 'Hypersonic inlets', checks: ['Pressure recovery', 'Mass-flow capture', 'Shock alignment'], applicability: 'Clause mapping not audited' },
  { standard: 'MIL-E-5007D', domain: 'Propulsion systems', checks: ['Pressure recovery', 'Distortion', 'Stability margin'], applicability: 'Applicability not established' },
  { standard: 'AMS 4928', domain: 'Ti-6Al-4V material', checks: ['Composition', 'Tensile properties', 'Temperature limits'], applicability: 'Material certificate not checked' },
  { standard: 'AS9100D', domain: 'Quality management', checks: ['Traceability', 'Tolerance records', 'Configuration control'], applicability: 'No QMS audit performed' },
  { standard: 'NASA-CR-195446', domain: 'CFD validation reference', checks: ['Grid study', 'Model sensitivity', 'Experimental correlation'], applicability: 'Reference suitability not audited' },
];

const ValidationEnginePanel: React.FC = () => {
  const [activeStandard, setActiveStandard] = useState(0);
  const passCount = SCRAMJET_INLET_VALIDATION.filter(v => v.status === 'pass').length;
  const warnCount = SCRAMJET_INLET_VALIDATION.filter(v => v.status === 'warn').length;
  const failCount = SCRAMJET_INLET_VALIDATION.filter(v => v.status === 'fail').length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold af-gradient-text">Validation & Constraint Engine</h2>
          <p className="text-xs" style={{ color: '#7688a6' }}>
            Derived design screens · standards references are unverified; no compliance assessment
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ color: '#ffaa00', background: 'rgba(255,170,0,0.08)' }}>
          <Shield size={14} />
          Heuristic screen only — not certified or standards-compliant
        </div>
      </div>

      {/* Transparent counts of deterministic prototype screens, not a score. */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="af-glass-card p-4 text-center" style={{ border: '1px solid rgba(0,255,136,0.15)' }}>
          <div className="text-2xl font-bold" style={{ color: '#00ff88' }}>{passCount}</div>
          <div className="text-xs mt-1" style={{ color: '#7688a6' }}>Checks PASS</div>
          <div className="flex justify-center mt-1">
            <CheckCircle size={16} style={{ color: '#00ff88' }} />
          </div>
        </div>
        <div className="af-glass-card p-4 text-center" style={{ border: '1px solid rgba(255,170,0,0.15)' }}>
          <div className="text-2xl font-bold" style={{ color: '#ffaa00' }}>{warnCount}</div>
          <div className="text-xs mt-1" style={{ color: '#7688a6' }}>Checks WARN</div>
          <div className="flex justify-center mt-1">
            <AlertTriangle size={16} style={{ color: '#ffaa00' }} />
          </div>
        </div>
        <div className="af-glass-card p-4 text-center" style={{ border: '1px solid rgba(255,59,92,0.15)' }}>
          <div className="text-2xl font-bold" style={{ color: '#ff3b5c' }}>{failCount}</div>
          <div className="text-xs mt-1" style={{ color: '#7688a6' }}>Checks FAIL</div>
          <div className="flex justify-center mt-1">
            <XCircle size={16} style={{ color: '#ff3b5c' }} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Checks list */}
        <div className="lg:col-span-2 space-y-3">
          {/* Validation checks */}
          <div className="af-glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <CheckSquare size={14} style={{ color: '#00d4ff' }} />
              <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Derived design screens — Scramjet inlet</span>
            </div>
            <div className="space-y-2">
              {SCRAMJET_INLET_VALIDATION.map((v, i) => {
                const status = v.status;
                const colors = { pass: '#00ff88', warn: '#ffaa00', fail: '#ff3b5c', pending: '#7688a6' };
                const color = colors[status];
                return (
                  <motion.div
                    key={v.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="flex items-start gap-3 p-3 rounded-lg"
                    style={{ background: `${color}08`, border: `1px solid ${color}20` }}
                  >
                    <div className="flex-shrink-0 mt-0.5">
                      {status === 'pass' && <CheckCircle size={14} style={{ color }} />}
                      {status === 'warn' && <AlertTriangle size={14} style={{ color }} />}
                      {status === 'fail' && <XCircle size={14} style={{ color }} />}
                      {status === 'pending' && (
                        <div className="w-3.5 h-3.5 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: color }} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold" style={{ color: '#e8f4ff' }}>{v.check}</span>
                        <span className={`af-badge-${status === 'pending' ? 'info' : status}`}>
                          {status.toUpperCase()}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-3 mt-1 text-xs">
                        <span><span style={{ color: '#7688a6' }}>Computed: </span>
                          <span style={{ color }}>{v.computed}</span></span>
                        <span><span style={{ color: '#7688a6' }}>Required: </span>
                          <span style={{ color: '#8ba8cc' }}>{v.required}</span></span>
                      </div>
                      <div className="text-xs mt-1 font-mono" style={{ color: '#9f5ffb' }}>
                        Reference label only · clause mapping not audited: {v.standard}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Physics constraints */}
          <div className="af-glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp size={14} style={{ color: '#00d4ff' }} />
              <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Physics Constraint Validation</span>
            </div>
            <div className="overflow-x-auto">
              <table className="af-table">
                <thead>
                  <tr>
                    <th>Constraint</th>
                    <th>Formula</th>
                    <th>Computed</th>
                    <th>Target</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {SCRAMJET_INLET_PHYSICS.map(c => (
                    <tr key={c.id}>
                      <td style={{ color: '#e8f4ff' }}>{c.name}</td>
                      <td className="font-mono text-xs" style={{ color: '#9f5ffb' }}>{c.formula}</td>
                      <td className="font-mono font-semibold" style={{ color: '#00d4ff' }}>{c.computed}</td>
                      <td className="font-mono" style={{ color: '#8ba8cc' }}>{c.target}</td>
                      <td><span className={`af-badge-${c.status}`}>{c.status.toUpperCase()}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* References only: these records are not evidence of compliance. */}
        <div className="space-y-4">
          <div className="af-glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <BookOpen size={14} style={{ color: '#ff6b2b' }} />
              <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Standards references · unverified</span>
            </div>
            <p className="text-xs mb-3" style={{ color: '#ffaa00' }}>
              No clause-by-clause traceability or compliance assessment has been performed. These labels are references only; all checks below are unverified.
            </p>
            <div className="space-y-1.5">
              {COMPLIANCE_MATRIX.map((std, i) => (
                <button
                  key={std.standard}
                  onClick={() => setActiveStandard(i)}
                  className="w-full flex items-center justify-between p-2.5 rounded-lg text-left transition-all"
                  style={{
                    background: activeStandard === i ? 'rgba(255,170,0,0.08)' : 'rgba(0,0,0,0.2)',
                    border: `1px solid ${activeStandard === i ? 'rgba(255,170,0,0.2)' : 'rgba(0,212,255,0.05)'}`,
                  }}
                >
                  <div>
                    <div className="text-xs font-mono font-semibold" style={{ color: '#00d4ff' }}>{std.standard}</div>
                    <div className="text-xs" style={{ color: '#7688a6', fontSize: '10px' }}>{std.domain}</div>
                  </div>
                  <span className="af-badge-warn">UNVERIFIED</span>
                </button>
              ))}
            </div>

            <div className="mt-3 p-3 rounded-lg" style={{ background: 'rgba(0,0,0,0.25)', border: '1px solid rgba(0,212,255,0.08)' }}>
              <div className="text-xs font-bold mb-2" style={{ color: '#00d4ff' }}>
                {COMPLIANCE_MATRIX[activeStandard].standard}
              </div>
              {COMPLIANCE_MATRIX[activeStandard].checks.map((check) => (
                <div key={check} className="flex items-center gap-2 text-xs py-1">
                  <span style={{ color: '#ffaa00' }}>?</span>
                  <span style={{ color: '#8ba8cc' }}>{check} — unverified</span>
                </div>
              ))}
              <div className="text-xs mt-2" style={{ color: '#ffaa00' }}>
                {COMPLIANCE_MATRIX[activeStandard].applicability}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ValidationEnginePanel;
