import React, { useState } from 'react';
import { DEFAULT_ANALYSIS as A, evaluateInletRules } from '../../lib/inletDesign';

// Counted from the rule engine, not typed. Notes that still need a solver or a
// measurement are excluded from the denominator rather than counted as passes.
const RULES = evaluateInletRules(A);
const PASSING = RULES.filter((r) => r.status === 'pass').length;
const TOTAL = RULES.filter((r) => r.status !== 'unknown').length;
import { Download, Package, FileText, GitBranch, CheckCircle, Shield, Zap, AlertTriangle, Lock } from 'lucide-react';

// Format catalog: descriptive metadata only (labels, standards, categories).
// There are no file sizes because there are no files — nothing has been
// generated, and this build cannot produce these artifacts.
const EXPORT_FORMATS = [
  { id: 'step', label: 'STEP (AP214)', ext: '.step', category: 'CAD', desc: 'ISO 10303-214 · FreeCAD, CATIA, NX compatible', color: '#00d4ff' },
  { id: 'iges', label: 'IGES 5.3', ext: '.igs', category: 'CAD', desc: 'ANSI Y14.26M · Legacy CAD interchange', color: '#00d4ff' },
  { id: 'stl', label: 'STL (Binary)', ext: '.stl', category: 'CAD', desc: 'Stereolithography · 3D printing / meshing', color: '#0066ff' },
  { id: 'brep', label: 'B-Rep (OCC)', ext: '.brep', category: 'CAD', desc: 'OpenCASCADE B-Rep format · Exact geometry', color: '#0066ff' },
  { id: 'vtk', label: 'VTK PolyData', ext: '.vtk', category: 'CFD', desc: 'ParaView / VTK visualization · Mach field', color: '#9f5ffb' },
  { id: 'openfoam', label: 'OpenFOAM Case', ext: '.tar.gz', category: 'CFD', desc: 'Complete case: mesh + fields + control', color: '#9f5ffb' },
  { id: 'su2', label: 'SU2 Config', ext: '.cfg', category: 'CFD', desc: 'Stanford University Solver configuration', color: '#7c3aed' },
  { id: 'pdf', label: 'Design Report', ext: '.pdf', category: 'Report', desc: 'Full traceability · AIAA standard format', color: '#ff6b2b' },
  { id: 'json', label: 'CEP Bundle', ext: '.json', category: 'Platform', desc: 'CAD Exchange Protocol · Complete parameter set', color: '#00ff88' },
  { id: 'csv', label: 'Performance Data', ext: '.csv', category: 'Report', desc: 'Force coefficients · Wall pressures · BL data', color: '#ffaa00' },
];

// CEP manifest preview. Every field either derives from the design point or
// states plainly that it does not exist. A real manifest can only be written
// by the WP1 CAD→CEP path after a kernel and a solver have actually run.
const CEP_MANIFEST = {
  protocol_version: 'CEP/1.0',
  component_type: 'mixed-compression-scramjet-inlet',
  design_mach: A.design.mach,
  cad_tool: 'none attached — geometry has never been generated',
  cfd_solver: 'not run — physics NOT_RUN (WP1/WP2)',
  geometry_file: 'not generated',
  mesh_file: 'not generated',
  bc_file: 'not generated',
  validation_status: 'PREVIEW — not certified',
  eta_p: A.performance.totalPressureRecovery,
  isolator_mach: A.performance.isolatorMach,
  mass_flow: 'requires CFD',
  confidence_score: null,
  autonomy_level: 2,
  llm_provider: 'none — no model is called by this application',
};

const ITARPanel: React.FC = () => (
  <div className="af-glass-card p-4" style={{ border: '1px solid rgba(255,107,43,0.2)' }}>
    <div className="flex items-center gap-2 mb-3">
      <Shield size={14} style={{ color: '#ff6b2b' }} />
      <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Export-control workflow (ITAR/EAR) — preview</span>
      <span className="af-badge-warn ml-auto">NOT ENFORCED</span>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {[
        { label: 'ITAR Classification', value: 'Not classified — no policy engine runs', ok: false },
        { label: 'EAR ECCN', value: 'Not determined — requires a compliance review', ok: false },
        { label: 'IP Protection', value: 'No egress control implemented in this build', ok: false },
        { label: 'Access Control', value: 'No authentication or audit log in this build', ok: false },
        { label: 'Export Restriction', value: 'No export gate — nothing is checked before download', ok: false },
        { label: 'Data Residency', value: 'Browser only, no server, no persistence', ok: false },
      ].map(item => (
        <div key={item.label} className="flex items-center gap-2 p-2 rounded text-xs"
          style={{ background: 'rgba(255,107,43,0.05)', border: '1px solid rgba(255,107,43,0.1)' }}>
          {item.ok ? (
            <CheckCircle size={12} style={{ color: '#00ff88', flexShrink: 0 }} />
          ) : (
            <AlertTriangle size={12} style={{ color: '#ffaa00', flexShrink: 0 }} />
          )}
          <div>
            <div className="font-semibold" style={{ color: '#e8f4ff' }}>{item.label}</div>
            <div style={{ color: '#8ba8cc', fontSize: '10px' }}>{item.value}</div>
          </div>
        </div>
      ))}
    </div>
  </div>
);

const EXPORT_NOTE = 'No export backend is attached — download actions are disabled in this build. See Export Control for the gate that will apply once the pipeline exists.';

const ExportHandoffPanel: React.FC = () => {
  const [selectedFormats, setSelectedFormats] = useState<string[]>(['step', 'pdf', 'json']);
  const [activeTab, setActiveTab] = useState<'formats' | 'cep' | 'itar'>('formats');

  const toggleFormat = (id: string) => {
    setSelectedFormats(prev =>
      prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id]
    );
  };

  const categories = [...new Set(EXPORT_FORMATS.map(f => f.category))];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold af-gradient-text">Export & Handoff</h2>
          <p className="text-xs" style={{ color: '#7688a6' }}>
            STEP · IGES · STL · OpenFOAM · CEP Protocol · Design Report · export-control workflow: preview
          </p>
        </div>
        <div className="flex gap-2">
          <button className="af-btn-secondary flex items-center gap-2 text-xs py-2 px-3" disabled title={EXPORT_NOTE} style={{ opacity: 0.5, cursor: 'not-allowed' }}>
            <Package size={13} /> Bundle ({selectedFormats.length})
          </button>
          <button className="af-btn-primary flex items-center gap-2" disabled title={EXPORT_NOTE} style={{ opacity: 0.5, cursor: 'not-allowed' }}>
            <Lock size={14} /> Export Selected
          </button>
        </div>
      </div>
      <p className="text-xs" style={{ color: '#ffaa00' }} role="note">{EXPORT_NOTE}</p>

      {/* Design-point banner — nothing has been generated */}
      <div
        className="rounded-xl p-4"
        style={{
          background: 'linear-gradient(135deg, rgba(255,170,0,0.05) 0%, rgba(0,212,255,0.05) 100%)',
          border: '1px solid rgba(255,170,0,0.25)',
        }}
      >
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} style={{ color: '#ffaa00' }} />
            <span className="text-sm font-bold" style={{ color: '#ffaa00' }}>No Package — Preview Only</span>
          </div>
          <div className="h-4 w-px" style={{ background: 'rgba(255,170,0,0.3)' }} />
          <div className="text-xs" style={{ color: '#8ba8cc' }}>Component: Mixed-Compression Scramjet Inlet M5.5 (design point)</div>
          <div className="h-4 w-px" style={{ background: 'rgba(255,170,0,0.3)' }} />
          <span className="af-badge-warn">{PASSING}/{TOTAL} RULES PASS (derived)</span>
          <span className="af-badge-info">π={A.performance.totalPressureRecovery.toFixed(3)}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="af-glass-card overflow-hidden">
        <div className="flex border-b" style={{ borderColor: 'rgba(0,212,255,0.08)' }}>
          {[
            { id: 'formats', label: 'Export Formats', icon: <Download size={12} /> },
            { id: 'cep', label: 'CEP Protocol Manifest', icon: <GitBranch size={12} /> },
            { id: 'itar', label: 'Security & Compliance', icon: <Shield size={12} /> },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className="flex items-center gap-1.5 px-5 py-3 text-xs font-semibold transition-colors"
              style={{
                color: activeTab === tab.id ? '#00d4ff' : '#7688a6',
                borderBottom: activeTab === tab.id ? '2px solid #00d4ff' : '2px solid transparent',
                background: activeTab === tab.id ? 'rgba(0,212,255,0.05)' : 'transparent',
              }}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        <div className="p-4">
          {activeTab === 'formats' && (
            <div className="space-y-4">
              <p className="text-xs" style={{ color: '#7688a6' }}>
                Selection is remembered for when a backend exists. Nothing to download yet:
                no file has been generated by any tool in this build.
              </p>
              {categories.map(cat => (
                <div key={cat}>
                  <div className="af-section-label mb-2">{cat.toUpperCase()} FILES</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {EXPORT_FORMATS.filter(f => f.category === cat).map(fmt => {
                      const isSelected = selectedFormats.includes(fmt.id);
                      return (
                        <div
                          key={fmt.id}
                          className="flex items-center gap-3 p-3 rounded-xl transition-all cursor-pointer"
                          style={{
                            background: isSelected ? `${fmt.color}08` : 'rgba(0,0,0,0.2)',
                            border: `1px solid ${isSelected ? `${fmt.color}25` : 'rgba(0,212,255,0.05)'}`,
                          }}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isSelected}
                          aria-label={`Select ${fmt.label} for export`}
                          onClick={() => toggleFormat(fmt.id)}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleFormat(fmt.id);
                            }
                          }}
                        >
                          {/* Checkbox */}
                          <div
                            className="w-4 h-4 rounded border-2 flex-shrink-0 flex items-center justify-center"
                            style={{
                              borderColor: isSelected ? fmt.color : '#7688a6',
                              background: isSelected ? fmt.color : 'transparent',
                            }}
                          >
                            {isSelected && <CheckCircle size={10} style={{ color: '#000' }} />}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold font-mono" style={{ color: fmt.color }}>{fmt.label}</span>
                              <span className="text-xs" style={{ color: '#7688a6' }}>{fmt.ext}</span>
                            </div>
                            <div className="text-xs mt-0.5" style={{ color: '#7688a6', fontSize: '10px' }}>{fmt.desc}</div>
                          </div>

                          {/* Download — disabled: no backend, no files */}
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <button
                              disabled
                              title={EXPORT_NOTE}
                              aria-label={`Download ${fmt.label} — disabled: no export backend attached`}
                              className="p-1.5 rounded-lg"
                              style={{ background: `${fmt.color}08`, color: '#5b6580', cursor: 'not-allowed' }}
                            >
                              <Lock size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'cep' && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Zap size={13} style={{ color: '#00ff88' }} />
                <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>CAD Exchange Protocol (CEP) — v1.0</span>
                <span className="af-badge-warn ml-auto">NOT READY — PREVIEW</span>
              </div>
              <div className="af-terminal rounded-xl overflow-hidden">
                <div className="af-terminal-header">
                  <div className="af-terminal-dot" style={{ background: '#ff5f57' }} />
                  <div className="af-terminal-dot" style={{ background: '#febc2e' }} />
                  <div className="af-terminal-dot" style={{ background: '#28c840' }} />
                  <span className="text-xs ml-2" style={{ color: '#7688a6' }}>CEP manifest · preview — no files exist yet</span>
                </div>
                <div className="p-4 font-mono text-xs overflow-x-auto" style={{ lineHeight: 1.8 }}>
                  <div style={{ color: '#a8d8ff' }}>{'{'}</div>
                  {Object.entries(CEP_MANIFEST).map(([key, value], i, arr) => (
                    <div key={key} style={{ color: '#a8d8ff', paddingLeft: '1.5em' }}>
                      <span style={{ color: '#9f5ffb' }}>{JSON.stringify(key)}</span>
                      <span>: </span>
                      <span style={{ color: '#00ff88' }}>{JSON.stringify(value)}</span>
                      {i < arr.length - 1 ? ',' : ''}
                    </div>
                  ))}
                  <div style={{ color: '#a8d8ff' }}>{'}'}</div>
                </div>
              </div>
              <div className="flex gap-2 mt-4">
                <button className="af-btn-secondary flex items-center gap-2 text-xs py-2 px-3" disabled title="No CFD backend is attached; nothing can be sent." style={{ opacity: 0.5, cursor: 'not-allowed' }}>
                  <GitBranch size={12} /> Send to CFD Agent
                </button>
                <button className="af-btn-secondary flex items-center gap-2 text-xs py-2 px-3" disabled title="No CEP bundle exists; none can be produced in this build." style={{ opacity: 0.5, cursor: 'not-allowed' }}>
                  <Lock size={12} /> Download CEP Bundle
                </button>
              </div>
            </div>
          )}

          {activeTab === 'itar' && <ITARPanel />}
        </div>
      </div>

      {/* Traceability */}
      <div className="af-glass-card p-4">
        <div className="flex items-center gap-2 mb-4">
          <FileText size={14} style={{ color: '#ff6b2b' }} />
          <span className="text-sm font-semibold" style={{ color: '#e8f4ff' }}>Design Traceability Chain</span>
          <span className="af-badge-warn ml-auto">TRACEABILITY PREVIEW · NOT AUDITED</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: 'NL Intent', detail: 'local parse · no LLM', color: '#9f5ffb' },
            { label: 'Requirements', detail: 'design-point fixture', color: '#00d4ff' },
            { label: 'Physics Calc', detail: 'Oblique shock theory', color: '#0066ff' },
            { label: 'CAD Geometry', detail: 'not generated', color: '#5b6580' },
            { label: 'Validation', detail: `${PASSING}/${TOTAL} rules pass · ${RULES.length - TOTAL} need a solver`, color: '#ffaa00' },
            { label: 'CFD Simulation', detail: 'not run', color: '#5b6580' },
            { label: 'Export Package', detail: 'none exists', color: '#5b6580' },
          ].map((step, i) => (
            <React.Fragment key={step.label}>
              <div
                className="p-2 rounded-lg text-center"
                style={{ background: `${step.color}08`, border: `1px solid ${step.color}20`, minWidth: '90px' }}
              >
                <div className="text-xs font-semibold" style={{ color: step.color }}>{step.label}</div>
                <div className="text-xs mt-0.5" style={{ color: '#7688a6', fontSize: '10px' }}>{step.detail}</div>
              </div>
              {i < 6 && (
                <div className="text-sm" style={{ color: '#7688a6' }}>→</div>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ExportHandoffPanel;
