import { describe, expect, it, vi } from 'vitest';
import { JOB_CONTRACT_VERSION } from './jobContract';
import { SseTransport, WorkerTransport } from './jobTransports';
import type { JobEventV1 } from './jobContract';

const sha = 'b'.repeat(64);
const receipt = { id: 'job123456', status: 'queued', events_url: '/v1/jobs/job123456/events' };
const su2Request = {
  schema: JOB_CONTRACT_VERSION as typeof JOB_CONTRACT_VERSION,
  engine: 'su2-wedge' as const,
  parameters: { kind: 'wedge' as const, mach: 5.5, theta_deg: 10, target_mesh_size_m: 0.04 },
};
const browserRequest = {
  schema: JOB_CONTRACT_VERSION as typeof JOB_CONTRACT_VERSION,
  engine: 'browser-euler' as const,
  parameters: { mach: 5.5, altitudeM: 27_000, wedgeAngleDeg: 10, materialId: 'c-c' },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

class FakeEventSource {
  closed = false;
  listeners = new Map<string, Set<EventListener>>();
  constructor(public readonly url: string) {}
  addEventListener(type: string, listener: EventListener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }
  close(): void { this.closed = true; }
  emit(type: string, data: unknown, id: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ type, lastEventId: id, data: JSON.stringify(data) } as unknown as MessageEvent<string>);
    }
  }
}

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  postMessage(message: unknown): void { this.posted.push(message); }
  terminate(): void { this.terminated = true; }
  emit(message: unknown): void { this.onmessage?.({ data: message } as MessageEvent); }
}

describe('SseTransport', () => {
  it('submits through a relative URL with a body-bound idempotency key', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(receipt, 202);
    });
    const transport = new SseTransport('/v1', { fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await transport.submit(su2Request);
    expect(result).toEqual(receipt);
    expect(calls[0].url).toBe('/v1/jobs');
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f]{64}$/);
    const expected = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(calls[0].init?.body as string))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    expect(headers['Idempotency-Key']).toBe(expected);
    expect(calls[0].init?.body).not.toContain('command');
    expect(calls[0].init?.body).not.toContain('localhost');
  });

  it('normalises server errors instead of trusting prose fields', async () => {
    const transport = new SseTransport('/v1', {
      fetchImpl: (async () => jsonResponse({ error: { status: 'runner_unconfigured', detail: 'no token' } }, 503)) as unknown as typeof fetch,
    });
    await expect(transport.submit(su2Request)).rejects.toThrow('runner_unconfigured: no token');
  });

  it('rejects a wrong engine and a malformed state', async () => {
    const transport = new SseTransport('/v1', {
      fetchImpl: (async () => jsonResponse({ id: 'x', status: 'exploded' })) as unknown as typeof fetch,
    });
    await expect(transport.submit(browserRequest)).rejects.toThrow('only su2-wedge');
    await expect(transport.status('job123456')).rejects.toThrow('malformed job state');
  });

  it('streams known events, drops unknown ones, and resumes from a cursor', () => {
    const sources: FakeEventSource[] = [];
    const received: JobEventV1[] = [];
    const transport = new SseTransport('/v1', {
      eventSource: ((url: string) => {
        const source = new FakeEventSource(url);
        sources.push(source);
        return source as unknown as EventSource;
      }),
    });
    const stop = transport.subscribe('job123456', 3, (record) => received.push(record));
    expect(sources[0].url).toBe('/v1/jobs/job123456/events?last_event_id=3');
    sources[0].emit('running', {}, '4');
    sources[0].emit('future-event', {}, '5');
    sources[0].emit('failed', { error: 'runner disabled' }, '6');
    expect(received.map((e) => e.event)).toEqual(['running', 'failed']);
    expect(received[1].data.error).toBe('runner disabled');
    stop();
    expect(sources[0].closed).toBe(true);
  });

  it('returns a hash-verified artifact or fails closed on a mismatch', async () => {
    const content = 'bundle bytes';
    const expected = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    const fetchImpl = (async () => new Response(content, { status: 200 })) as unknown as typeof fetch;
    const transport = new SseTransport('/v1', { fetchImpl });
    const good = await transport.artifact('job123456', 'aeroforge-run.zip', expected);
    expect(good.verified).toBe(true);
    expect(good.sha256).toBe(expected);
    const bad = await transport.artifact('job123456', 'aeroforge-run.zip', sha);
    expect(bad.verified).toBe(false);
    await expect(transport.artifact('job123456', 'rm -rf /')).rejects.toThrow('not allowlisted');
  });

  it('reads the artifact descriptor from the replayed event log', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/jobs/job123456')) return jsonResponse({
        id: 'job123456', status: 'succeeded', request: {}, created: 1, updated: 2, error: null,
      });
      if (url.includes('/events?')) {
        return new Response(
          `id: 1\nevent: queued\ndata: {}\n\nid: 2\nevent: artifacts\ndata: ${JSON.stringify({
            manifest: 'manifest.json', bundle: 'aeroforge-run.zip', bundle_sha256: sha,
          })}\n\nbad frame without data\n\n`,
          { status: 200 },
        );
      }
      return jsonResponse({}, 404);
    });
    const transport = new SseTransport('/v1', {
      fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 100,
    });
    await expect(transport.result('job123456')).resolves.toEqual({
      manifest: 'manifest.json', bundle: 'aeroforge-run.zip', bundle_sha256: sha,
    });
  });
});

describe('WorkerTransport', () => {
  it('streams typed events and resolves the result through the shared contract', async () => {
    const worker = new FakeWorker();
    const modes: string[] = [];
    const transport = new WorkerTransport(
      () => worker as unknown as Worker,
      async () => ({ ok: true }),
      (mode) => modes.push(mode),
    );
    const receipt = await transport.submit(browserRequest);
    expect(receipt.id).toBe('worker-1');
    expect(worker.posted[0]).toMatchObject({ kind: 'run', id: 1 });

    const received: JobEventV1[] = [];
    const stop = transport.subscribe(receipt.id, 0, (record) => received.push(record));
    worker.emit({ kind: 'event', id: 1, event: { type: 'progress', stage: 'solve', fraction: 0.5 } });
    worker.emit({ kind: 'event', id: 1, event: { type: 'future-event' } });
    worker.emit({ kind: 'result', id: 1, result: { ok: true } });
    expect(received.map((e) => e.event)).toEqual(['queued', 'progress', 'complete']);
    await expect(transport.result(receipt.id)).resolves.toEqual({ ok: true });
    // A terminal job is not sent a late cancellation message.
    await transport.cancel(receipt.id);
    expect(worker.posted).toHaveLength(1);
    stop();
    expect(modes).toEqual(['worker']);
  });

  it('forwards cancellation to an active Worker and resolves cancelled', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerTransport(
      () => worker as unknown as Worker,
      async () => ({ ok: true }),
    );
    const receipt = await transport.submit(browserRequest);
    const received: JobEventV1[] = [];
    transport.subscribe(receipt.id, 0, (record) => received.push(record));
    await transport.cancel(receipt.id);
    expect(worker.posted[1]).toMatchObject({ kind: 'cancel', id: 1 });
    worker.emit({ kind: 'cancelled', id: 1 });
    await expect(transport.result(receipt.id)).resolves.toBeNull();
    expect(received.map((e) => e.event)).toContain('cancelled');
  });

  it('falls back inline when the Worker cannot start', async () => {
    const seen: string[] = [];
    const modes: string[] = [];
    const transport = new WorkerTransport(
      () => { throw new Error('blob worker blocked'); },
      async (_request, onEvent) => {
        onEvent('verdict', { betaDeg: 18 });
        return { inline: true };
      },
      (mode, reason) => { modes.push(`${mode}:${reason ?? ''}`); },
    );
    const receipt = await transport.submit(browserRequest);
    const received: JobEventV1[] = [];
    transport.subscribe(receipt.id, 0, (record) => received.push(record));
    await expect(transport.result(receipt.id)).resolves.toEqual({ inline: true });
    expect(seen).toEqual([]);
    expect(modes[0]).toContain('inline:');
    expect(received.map((e) => e.event)).toContain('verdict');
  });

  it('keeps cancellation semantics when the inline fallback is cancelled', async () => {
    const transport = new WorkerTransport(
      () => { throw new Error('blob worker blocked'); },
      async (_request, _onEvent, shouldCancel) => {
        // Yield once so the caller can cancel after submit() returns but before
        // the fallback resolves its result.
        await Promise.resolve();
        return shouldCancel() ? null : { inline: true };
      },
    );
    const receipt = await transport.submit(browserRequest);
    const received: JobEventV1[] = [];
    transport.subscribe(receipt.id, 0, (record) => received.push(record));
    await transport.cancel(receipt.id);
    await expect(transport.result(receipt.id)).resolves.toBeNull();
    expect(received.map((e) => e.event)).toContain('cancelled');
    expect(received.map((e) => e.event)).not.toContain('complete');
  });

  it('keeps event ids monotonic after the bounded history rolls over', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerTransport(
      () => worker as unknown as Worker,
      async () => ({ ok: true }),
    );
    const receipt = await transport.submit(browserRequest);
    const received: JobEventV1[] = [];
    transport.subscribe(receipt.id, 0, (record) => received.push(record));
    for (let i = 0; i < 205; i += 1) {
      worker.emit({ kind: 'event', id: 1, event: { type: 'log', message: `${i}` } });
    }
    expect(received.at(-1)?.data.message).toBe('204');
    expect(received.at(-1)?.id).toBe(206);
  });

  it('refuses an engine it cannot run and refuses worker artifacts', async () => {
    const transport = new WorkerTransport(
      () => new FakeWorker() as unknown as Worker,
      async () => ({}),
    );
    await expect(transport.submit(su2Request)).rejects.toThrow('only browser-euler');
    await expect(transport.artifact()).rejects.toThrow('no server artifacts');
  });
});
