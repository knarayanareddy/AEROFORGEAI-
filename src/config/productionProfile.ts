import type { AppSection } from '../types/aeroforge';

/**
 * The first supported release is intentionally narrow: an offline, deterministic
 * wedge/Euler verification cockpit. It does not claim CAD-kernel, external-CFD,
 * FEA, retrieval, optimization, or multi-tenant service capabilities.
 *
 * `AEROFORGE_PROFILE=production` is a build-time boundary, not a security
 * boundary. The API and worker must still be deployed separately with their own
 * authentication and sandbox controls.
 */
export const PRODUCTION_SCOPE_ID = 'validated-wedge-euler-v1' as const;

export const PRODUCTION_SECTIONS = ['dashboard', 'phase1-wedge'] as const satisfies readonly AppSection[];

export const DEMO_SECTIONS = [
  'cad-agent',
  'cfd-agent',
  'geometry-engine',
  'knowledge-graph',
  'validation',
  'optimization',
  'export',
] as const satisfies readonly AppSection[];

export type AppProfile = 'demo' | 'production';

const rawProfile = String(import.meta.env.AEROFORGE_PROFILE ?? 'demo').toLowerCase();

if (rawProfile !== 'demo' && rawProfile !== 'production') {
  throw new Error(`Unsupported AEROFORGE_PROFILE=${rawProfile}; expected demo or production`);
}

export const APP_PROFILE: AppProfile = rawProfile as AppProfile;
export const isProductionProfile = APP_PROFILE === 'production';

export function isAllowedInProfile(section: AppSection): boolean {
  return !isProductionProfile || (PRODUCTION_SECTIONS as readonly string[]).includes(section);
}

export function profileLabel(): string {
  return isProductionProfile ? 'PRODUCTION · VALIDATED WEDGE / EULER ONLY' : 'DEMO · EXTENDED COCKPIT';
}
