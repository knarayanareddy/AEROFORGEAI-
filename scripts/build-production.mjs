#!/usr/bin/env node
/* global process */
import { spawnSync } from 'node:child_process';

const check = spawnSync(process.execPath, ['scripts/check-production-profile.mjs'], { stdio: 'inherit' });
if (check.status !== 0) process.exit(check.status ?? 1);

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(npm, ['run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, AEROFORGE_PROFILE: 'production' },
});
if (result.status !== 0) process.exit(result.status ?? 1);

const bundleCheck = spawnSync(process.execPath, ['scripts/check-production-bundle.mjs'], { stdio: 'inherit' });
process.exit(bundleCheck.status ?? 1);
