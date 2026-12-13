#!/usr/bin/env node
/* global console, process */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const failures = [];

const read = async (relative) => readFile(resolve(root, relative), 'utf8');
const scope = JSON.parse(await read('config/production-scope.json'));

if (scope.scopeId !== 'validated-wedge-euler-v1') failures.push('scope identifier drifted');
if (JSON.stringify(scope.sections) !== JSON.stringify(['dashboard', 'phase1-wedge'])) {
  failures.push('production profile must expose only dashboard and phase1-wedge');
}
if (scope.externalEngineExecution !== false) failures.push('external engine execution must be disabled');
if (scope.simulatedPanels !== false || scope.scaffoldPanels !== false) failures.push('simulated/scaffold panels must be disabled');

const app = await read('src/App.tsx');
const profile = await read('src/config/productionProfile.ts');
const wedge = await read('src/components/phase1/WedgeVerificationPanel.tsx');
const scopeDoc = await read('docs/adr-001-initial-production-scope.md');

for (const [needle, label] of [
  ["PRODUCTION_SECTIONS = ['dashboard', 'phase1-wedge']", 'production section allowlist'],
  ['isAllowedInProfile', 'route guard'],
  ['visibleSections={isProductionProfile ? PRODUCTION_SECTIONS : undefined}', 'sidebar allowlist'],
  ['!isProductionProfile', 'demo-only engine boundary'],
  ['validated-wedge-euler-v1', 'scope documentation'],
]) {
  if (![app, profile, wedge, scopeDoc].some((source) => source.includes(needle))) {
    failures.push(`missing production boundary evidence: ${label}`);
  }
}

const unsupportedUiFiles = [
  'src/components/layout/AeroForgeSidebar.tsx',
  'src/components/export/ExportHandoffPanel.tsx',
  'src/components/geometry/GeometryEnginePanel.tsx',
];
for (const file of unsupportedUiFiles) {
  const source = await read(file);
  for (const format of scope.unsupportedFormats) {
    if (new RegExp(`\\b${format.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'i').test(source)) {
      failures.push(`${file} still advertises unsupported format ${format}`);
    }
  }
}

if (failures.length) {
  console.error('production profile check: FAIL');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`production profile check: PASS (${scope.scopeId})`);
console.log(`exposed sections: ${scope.sections.join(', ')}`);
console.log(`allowed artifacts: ${scope.allowedArtifacts.join(', ')}`);
