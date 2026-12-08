import { describe, expect, it } from 'vitest';
import {
  JOB_CONTRACT_VERSION,
  JOB_EVENT_SCHEMA_VERSION,
  isJobEventV1,
  isTerminalStatusV1,
  parseArtifactDescriptor,
  parseJobError,
  parseJobState,
  parseServerEvent,
  parseSubmitReceipt,
  toServerBody,
  toWorkerRequest,
  type JobRequestV1,
} from './jobContract';

const goodEvent = {
  schema: JOB_EVENT_SCHEMA_VERSION,
  id: 7,
  event: 'artifacts',
  data: { bundle: 'aeroforge-run.zip' },
  created: 1,
};

describe('versioned job contract', () => {
  it('accepts a well-formed normalised event', () => {
    expect(isJobEventV1(goodEvent)).toBe(true);
  });

  it.each([
    ['wrong schema', { ...goodEvent, schema: 2 }],
    ['unknown event name', { ...goodEvent, event: 'totally-new-event' }],
    ['non-integer id', { ...goodEvent, id: 1.5 }],
    ['negative id', { ...goodEvent, id: -1 }],
    ['array data', { ...goodEvent, data: [] }],
    ['null data', { ...goodEvent, data: null }],
    ['NaN timestamp', { ...goodEvent, created: Number.NaN }],
    ['negative timestamp', { ...goodEvent, created: -1 }],
    ['string id is not parsed here', { ...goodEvent, id: '7' }],
  ])('fails closed on %s', (_name, candidate) => {
    expect(isJobEventV1(candidate)).toBe(false);
  });

  it('parses an SSE record with a string id and drops a malformed one', () => {
    expect(parseServerEvent({ id: '12', event: 'failed', data: { error: 'x' }, created: 3 }))
      .toMatchObject({ schema: 1, id: 12, event: 'failed', data: { error: 'x' }, created: 3 });
    expect(parseServerEvent({ id: 'not-an-id', event: 'queued', data: {} })).toBeNull();
    expect(parseServerEvent({ id: '1', event: 'never-seen', data: {} })).toBeNull();
    expect(parseServerEvent({ id: '1', event: 'queued', data: 'not an object' })).toBeNull();
  });

  it('parses submit receipts without trusting request-supplied URLs', () => {
    expect(parseSubmitReceipt({ id: 'abc123456', status: 'queued', events_url: '/v1/jobs/abc123456/events' }))
      .toEqual({ id: 'abc123456', status: 'queued', events_url: '/v1/jobs/abc123456/events' });
    expect(parseSubmitReceipt({ id: 'short', status: 'queued', events_url: '/v1/jobs/short/events' })).toBeNull();
    expect(parseSubmitReceipt({ id: 'abc123456', status: 'succeeded', events_url: '/v1/jobs/abc123456/events' })).toBeNull();
    expect(parseSubmitReceipt({ id: 'abc123456', status: 'queued', events_url: 'http://localhost:8000/v1/jobs/a/events' })).toBeNull();
  });

  it('accepts only known job states and terminal states', () => {
    expect(parseJobState({
      id: 'a', status: 'running', request: {}, created: 1, updated: 2, error: null,
    })).toMatchObject({ id: 'a', status: 'running' });
    expect(parseJobState({ id: 'a', status: 'exploded', request: {}, created: 1, updated: 2 })).toBeNull();
    expect(isTerminalStatusV1('succeeded')).toBe(true);
    expect(isTerminalStatusV1('running')).toBe(false);
  });

  it('requires an exact artifact descriptor, including a 64-hex digest', () => {
    const sha = 'a'.repeat(64);
    expect(parseArtifactDescriptor({
      manifest: 'manifest.json', bundle: 'aeroforge-run.zip', bundle_sha256: sha,
    })).toEqual({ manifest: 'manifest.json', bundle: 'aeroforge-run.zip', bundle_sha256: sha });
    expect(parseArtifactDescriptor({
      manifest: 'other.json', bundle: 'aeroforge-run.zip', bundle_sha256: sha,
    })).toBeNull();
    expect(parseArtifactDescriptor({
      manifest: 'manifest.json', bundle: 'aeroforge-run.zip', bundle_sha256: 'abc',
    })).toBeNull();
  });

  it('normalises both FastAPI and documented error envelopes', () => {
    expect(parseJobError({ detail: 'bad request' })).toEqual({ status: 'server_error', detail: 'bad request' });
    expect(parseJobError({ error: { status: 'not_found', detail: 'job not found' } }))
      .toEqual({ status: 'not_found', detail: 'job not found' });
    expect(parseJobError(null).status).toBe('server_error');
  });

  it('maps each engine to its own wire format with no extra fields', () => {
    const su2: JobRequestV1 = {
      schema: JOB_CONTRACT_VERSION, engine: 'su2-wedge',
      parameters: { kind: 'wedge', mach: 5.5, theta_deg: 10, target_mesh_size_m: 0.04 },
    };
    expect(toServerBody(su2 as Extract<JobRequestV1, { engine: 'su2-wedge' }>)).toEqual({
      kind: 'wedge', mach: 5.5, theta_deg: 10, target_mesh_size_m: 0.04,
    });
    const browser: JobRequestV1 = {
      schema: JOB_CONTRACT_VERSION, engine: 'browser-euler',
      parameters: { mach: 5.5, altitudeM: 27_000, wedgeAngleDeg: 10, materialId: 'c-c' },
    };
    const payload = toWorkerRequest(browser as Extract<JobRequestV1, { engine: 'browser-euler' }>);
    expect(payload).not.toHaveProperty('onSolveProgress');
    expect(payload).not.toHaveProperty('engine');
  });
});
