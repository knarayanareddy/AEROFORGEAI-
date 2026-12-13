#!/usr/bin/env node
/* global console, process */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const html = await readFile(resolve(root, 'dist/index.html'), 'utf8');
const failures = [];

for (const [pattern, label] of [
  [/\bDEMO MODE\b/i, 'demo banner'],
  [/\bIGES\b/i, 'unsupported IGES capability'],
  [/\bOpenFOAM\b/i, 'unsupported OpenFOAM capability'],
  [/\bSIMULATED\b/i, 'simulated provenance panel'],
  [/\bSCAFFOLD\b/i, 'scaffold panel'],
  [/\bCAD Agent\b/i, 'CAD agent panel'],
  [/\bCFD Agent\b/i, 'CFD agent panel'],
  [/\bKnowledge Graph\b/i, 'knowledge graph panel'],
  [/\bOptimization Loop\b/i, 'optimization panel'],
  /Natural Language/i,
  /AI-Native Aerospace/i,
  /multi-agent/i,
].map((entry) => Array.isArray(entry) ? entry : [entry, 'unsupported capability claim'])) {
  if (pattern.test(html)) failures.push(label);
}

for (const [pattern, label] of [
  [/PRODUCTION SCOPE/i, 'production scope banner'],
  [/validated-wedge-euler-v1/i, 'release scope identifier'],
  [/Wedge verification/i, 'wedge verification panel'],
]) {
  if (!pattern.test(html)) failures.push(`missing ${label}`);
}

if (failures.length) {
  console.error('production bundle check: FAIL');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('production bundle check: PASS (only the validated wedge / Euler release is bundled)');
