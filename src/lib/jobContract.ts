// Versioned job contract shared by the browser-worker and server-SSE transports.
//
// The two engines are deliberately distinct. `browser-euler` is the offline
// in-browser solver; `su2-wedge` is the local FastAPI job harness. A result from
// one is never presented as a result from the other. Both transports emit the
// same normalised event/state shapes so the UI can treat them uniformly without
// treating their physics evidence as interchangeable.
//
// Every parser here fails closed: malformed or unknown records return null and
// the caller drops them. Nothing in this file executes a command or reads a
// hostname from the request.

import type { PipelineEventType } from './phase1Pipeline';

export const JOB_CONTRACT_VERSION = 1 as const;
export const JOB_EVENT_SCHEMA_VERSION = 1 as const;

export type JobEngine = 'browser-euler' | 'su2-wedge';

export interface BrowserWedgeJobV1 {
  schema: typeof JOB_CONTRACT_VERSION;
  engine: 'browser-euler';
  parameters: {
    mach: number;
    altitudeM: number;
    wedgeAngleDeg: number;
    materialId: string;
    nx?: number;
    ny?: number;
  };
}

export interface Su2WedgeJobV1 {
  schema: typeof JOB_CONTRACT_VERSION;
  engine: 'su2-wedge';
  parameters: {
    kind: 'wedge';
    mach: number;
    theta_deg: number;
    target_mesh_size_m: number;
  };
}

export type JobRequestV1 = BrowserWedgeJobV1 | Su2WedgeJobV1;

export type JobStatusV1 = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'cancelling';
export const JOB_STATUSES: readonly JobStatusV1[] = [
  'queued', 'running', 'succeeded', 'failed', 'cancelled', 'cancelling',
];

export type TerminalJobStatusV1 = 'succeeded' | 'failed' | 'cancelled';
export const TERMINAL_STATUSES: readonly TerminalJobStatusV1[] = [
  'succeeded', 'failed', 'cancelled',
];

/** Server event names and the in-browser pipeline event names, normalised. */
export type ServerJobEventV1 =
  | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'artifacts';
export type JobEventNameV1 = ServerJobEventV1 | PipelineEventType;

export const SERVER_JOB_EVENTS: readonly ServerJobEventV1[] = [
  'queued', 'running', 'succeeded', 'failed', 'cancelled', 'artifacts',
];
export const PIPELINE_EVENTS: readonly PipelineEventType[] = [
  'started', 'stage', 'progress', 'log', 'verdict', 'artifact', 'failed', 'complete',
];

export interface JobEventV1 {
  schema: typeof JOB_EVENT_SCHEMA_VERSION;
  /** Server SSE id, or a monotonic local id for worker-originated events. */
  id: number;
  event: JobEventNameV1;
  data: Record<string, unknown>;
  created: number;
}

export interface SubmitReceiptV1 {
  id: string;
  status: 'queued';
  events_url: string;
}

export interface JobStateV1 {
  id: string;
  status: JobStatusV1;
  request: Record<string, unknown>;
  created: number;
  updated: number;
  error: string | null;
}

export interface ArtifactDescriptorV1 {
  manifest: string;
  bundle: string;
  bundle_sha256: string;
}

export interface JobErrorV1 {
  status: string;
  detail: string;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const hasName = <T extends string>(v: unknown, names: readonly T[]): v is T =>
  typeof v === 'string' && (names as readonly string[]).includes(v);

export function isJobStatusV1(v: unknown): v is JobStatusV1 {
  return hasName(v, JOB_STATUSES);
}

export function isTerminalStatusV1(v: JobStatusV1): v is TerminalJobStatusV1 {
  return hasName(v, TERMINAL_STATUSES);
}

export function isJobEventV1(raw: unknown): raw is JobEventV1 {
  if (!isObject(raw)) return false;
  return (
    raw.schema === JOB_EVENT_SCHEMA_VERSION &&
    Number.isSafeInteger(raw.id) && (raw.id as number) >= 0 &&
    hasName(raw.event, [...SERVER_JOB_EVENTS, ...PIPELINE_EVENTS]) &&
    isObject(raw.data) &&
    isFiniteNumber(raw.created) && raw.created >= 0
  );
}

/** Normalise a raw server SSE record. Null means drop it, never guess. */
export function parseServerEvent(raw: unknown): JobEventV1 | null {
  if (!isObject(raw)) return null;
  const event = raw.event;
  if (!hasName(event, SERVER_JOB_EVENTS)) return null;
  const id = raw.id;
  if (typeof id === 'string' && /^\d+$/.test(id)) {
    const parsed = Number(id);
    if (!Number.isSafeInteger(parsed)) return null;
    if (!isObject(raw.data)) return null;
    const data = raw.data;
    const created = isFiniteNumber(raw.created) ? raw.created : Date.now();
    return { schema: JOB_EVENT_SCHEMA_VERSION, id: parsed, event, data, created };
  }
  if (!Number.isSafeInteger(id) || (id as number) < 0) return null;
  const data = isObject(raw.data) ? raw.data : {};
  const created = isFiniteNumber(raw.created) ? raw.created : Date.now();
  return {
    schema: JOB_EVENT_SCHEMA_VERSION,
    id: id as number,
    event,
    data,
    created,
  };
}

export function parseSubmitReceipt(raw: unknown): SubmitReceiptV1 | null {
  if (!isObject(raw)) return null;
  const { id, status, events_url } = raw;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id) || id.length < 8) return null;
  if (status !== 'queued') return null;
  if (typeof events_url !== 'string' || !events_url.startsWith('/v1/jobs/')) return null;
  return { id, status: 'queued', events_url };
}

export function parseJobState(raw: unknown): JobStateV1 | null {
  if (!isObject(raw)) return null;
  const { id, status, request, created, updated, error } = raw;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (!isJobStatusV1(status)) return null;
  if (!isObject(request)) return null;
  if (!isFiniteNumber(created) || !isFiniteNumber(updated)) return null;
  if (error !== null && typeof error !== 'string') return null;
  return { id, status, request, created, updated, error };
}

export function parseArtifactDescriptor(data: Record<string, unknown>): ArtifactDescriptorV1 | null {
  const { manifest, bundle, bundle_sha256 } = data;
  if (manifest !== 'manifest.json') return null;
  if (bundle !== 'aeroforge-run.zip') return null;
  if (typeof bundle_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(bundle_sha256)) return null;
  return { manifest, bundle, bundle_sha256 };
}

/** Accept both the FastAPI default envelope and the documented stable envelope. */
export function parseJobError(raw: unknown): JobErrorV1 {
  if (!isObject(raw)) return { status: 'server_error', detail: 'unparseable server response' };
  if (isObject(raw.error)) {
    const status = typeof raw.error.status === 'string' ? raw.error.status : 'server_error';
    const detail = typeof raw.error.detail === 'string' ? raw.error.detail : 'server error';
    return { status, detail };
  }
  if (typeof raw.detail === 'string') return { status: 'server_error', detail: raw.detail };
  return { status: 'server_error', detail: 'unparseable server response' };
}

export function isBrowserWedgeJobV1(request: JobRequestV1): request is BrowserWedgeJobV1 {
  return request.schema === JOB_CONTRACT_VERSION && request.engine === 'browser-euler';
}

export function isSu2WedgeJobV1(request: JobRequestV1): request is Su2WedgeJobV1 {
  return request.schema === JOB_CONTRACT_VERSION && request.engine === 'su2-wedge';
}

/** The only body the server accepts. `extra="forbid"` rejects everything else. */
export function toServerBody(request: Su2WedgeJobV1): Record<string, unknown> {
  return {
    kind: 'wedge',
    mach: request.parameters.mach,
    theta_deg: request.parameters.theta_deg,
    target_mesh_size_m: request.parameters.target_mesh_size_m,
  };
}

/** The offline worker request cannot carry the shared callback. */
export function toWorkerRequest(request: BrowserWedgeJobV1) {
  return {
    mach: request.parameters.mach,
    altitudeM: request.parameters.altitudeM,
    wedgeAngleDeg: request.parameters.wedgeAngleDeg,
    materialId: request.parameters.materialId,
    ...(request.parameters.nx === undefined ? {} : { nx: request.parameters.nx }),
    ...(request.parameters.ny === undefined ? {} : { ny: request.parameters.ny }),
  };
}
