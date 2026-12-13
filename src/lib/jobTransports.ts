// Two transports behind one typed job contract.
//
// WorkerTransport keeps the offline in-browser solve, including the inline
// fallback when a Worker cannot start. SseTransport talks only to the local
// loopback harness through relative same-origin paths. No hostname, command,
// executable path, environment or bearer token is ever read from a request or
// stored in browser code: the dev proxy injects the token server-side.
//
// Neither transport turns a job status into a physics verdict.

import {
  JOB_CONTRACT_VERSION,
  SERVER_JOB_EVENTS,
  isBrowserWedgeJobV1,
  isJobEventV1,
  isSu2WedgeJobV1,
  parseArtifactDescriptor,
  parseJobError,
  parseJobState,
  parseServerEvent,
  parseSubmitReceipt,
  toServerBody,
  toWorkerRequest,
  type ArtifactDescriptorV1,
  type JobEventV1,
  type JobRequestV1,
  type JobStateV1,
  type Su2WedgeJobV1,
  type SubmitReceiptV1,
} from './jobContract';
import type { WorkerRequest, WorkerResponse } from '../workers/solver.worker';

export type TransportMode = 'worker' | 'inline' | 'api';

export interface ArtifactResult {
  name: string;
  blob: Blob;
  sha256: string;
  verified: boolean;
}

export interface JobTransport {
  readonly kind: 'browser-euler' | 'su2-wedge';
  submit(request: JobRequestV1, signal?: AbortSignal): Promise<SubmitReceiptV1>;
  status(id: string, signal?: AbortSignal): Promise<JobStateV1>;
  cancel(id: string, signal?: AbortSignal): Promise<void>;
  subscribe(id: string, after: number, onEvent: (event: JobEventV1) => void): () => void;
  result(id: string, signal?: AbortSignal): Promise<unknown>;
  artifact(id: string, name: string, expectedSha256?: string, signal?: AbortSignal): Promise<ArtifactResult>;
}

const event = (
  id: number,
  name: JobEventV1['event'],
  data: Record<string, unknown>,
): JobEventV1 => ({
  schema: JOB_CONTRACT_VERSION,
  id,
  event: name,
  data,
  created: Date.now(),
});

const failure = (message: string): never => {
  throw new Error(message);
};

/** Bounded fetch; a caller-supplied AbortSignal aborts it as well. */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
  doFetch: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { detail: `non-JSON response (${response.status})` };
  }
}

async function assertOk(response: Response): Promise<void> {
  if (response.ok) return;
  const parsed = parseJobError(await readJson(response));
  throw new Error(`${parsed.status}: ${parsed.detail}`);
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(data: Blob | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : await data.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return hex(digest);
}

// ── Offline worker transport ──────────────────────────────────────────────────

export type InlineRunner = (
  request: ReturnType<typeof toWorkerRequest>,
  onEvent: (name: JobEventV1['event'], data: Record<string, unknown>) => void,
  shouldCancel: () => boolean,
) => Promise<unknown>;

interface WorkerJob {
  internalId: number;
  events: JobEventV1[];
  /** Monotonic event ids must not be derived from the bounded array length. */
  nextEventId: number;
  listeners: Set<(event: JobEventV1) => void>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  result: Promise<unknown>;
  cancelled: boolean;
  terminal: boolean;
  worker?: Worker;
}

export class WorkerTransport implements JobTransport {
  readonly kind = 'browser-euler' as const;
  private nextId = 1;
  private jobs = new Map<string, WorkerJob>();
  private byInternalId = new Map<number, string>();
  private pendingRequests = new Map<string, ReturnType<typeof toWorkerRequest>>();

  constructor(
    private readonly createWorker: () => Worker,
    private readonly inlineRunner: InlineRunner,
    private readonly onMode?: (mode: TransportMode, reason?: string) => void,
  ) {}

  private deliver(jobId: string, record: JobEventV1): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    const last = job.events[job.events.length - 1];
    if (last && record.id <= last.id) return;
    job.events.push(record);
    if (job.events.length > 200) job.events.shift();
    for (const listener of job.listeners) listener(record);
  }

  private emit(jobId: string, name: JobEventV1['event'], data: Record<string, unknown>): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    this.deliver(jobId, event(job.nextEventId++, name, data));
  }

  private cleanup(job: WorkerJob): void {
    job.worker?.terminate();
    job.worker = undefined;
    this.byInternalId.delete(job.internalId);
  }

  private complete(jobId: string, result: unknown): void {
    const job = this.jobs.get(jobId);
    if (!job || job.terminal) return;
    job.terminal = true;
    this.cleanup(job);
    this.emit(jobId, 'complete', {});
    job.resolve(result);
  }

  private cancelComplete(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job || job.terminal) return;
    job.terminal = true;
    job.cancelled = true;
    this.cleanup(job);
    this.emit(jobId, 'cancelled', {});
    job.resolve(null);
  }

  private fail(jobId: string, message: string): void {
    const job = this.jobs.get(jobId);
    if (!job || job.terminal) return;
    job.terminal = true;
    this.cleanup(job);
    this.emit(jobId, 'failed', { error: message });
    job.reject(new Error(message));
  }

  private async fallback(jobId: string, reason: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || job.terminal) return;
    // A failed Worker must not keep receiving events while the same request is
    // retried inline. Keep cancellation state on the job so a cancel requested
    // during the hand-off is observed by the inline runner.
    this.cleanup(job);
    this.onMode?.('inline', reason);
    this.emit(jobId, 'log', { message: reason });
    try {
      const actual = this.pendingRequests.get(jobId);
      if (!actual) throw new Error('worker fallback request is unavailable');
      const result = await this.inlineRunner(
        actual,
        (name, data) => this.emit(jobId, name, data),
        () => job.cancelled,
      );
      if (job.cancelled || result === null) {
        this.cancelComplete(jobId);
      } else {
        this.complete(jobId, result);
      }
    } catch (err) {
      if (job.cancelled) {
        this.cancelComplete(jobId);
        return;
      }
      this.fail(jobId, err instanceof Error ? err.message : String(err));
    }
  }

  /** Exposed for tests that need the exact worker payload without a DOM. */
  payloadFor(id: string): ReturnType<typeof toWorkerRequest> | undefined {
    return this.pendingRequests.get(id);
  }

  async submit(request: JobRequestV1): Promise<SubmitReceiptV1> {
    if (!isBrowserWedgeJobV1(request)) {
      return failure('WorkerTransport accepts only browser-euler jobs');
    }
    const internalId = this.nextId++;
    const id = `worker-${internalId}`;
    let resolve!: (value: unknown) => void;
    let reject!: (error: Error) => void;
    const result = new Promise<unknown>((res, rej) => { resolve = res; reject = rej; });
    const job: WorkerJob = {
      internalId,
      events: [],
      nextEventId: 1,
      listeners: new Set(),
      resolve,
      reject,
      result,
      cancelled: false,
      terminal: false,
    };
    this.jobs.set(id, job);
    this.byInternalId.set(internalId, id);
    this.pendingRequests.set(id, toWorkerRequest(request));
    this.emit(id, 'queued', { engine: 'browser-euler' });

    try {
      const worker = this.createWorker();
      job.worker = worker;
      this.onMode?.('worker');
      worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        const msg = e.data;
        if (msg.id !== internalId) return;
        const jobId = this.byInternalId.get(internalId);
        if (!jobId) return;
        const target = this.jobs.get(jobId);
        if (!target || target.terminal) return;
        switch (msg.kind) {
          case 'event': {
            const p = msg.event as unknown as Record<string, unknown>;
            const record = event(target.nextEventId++, msg.event.type, p);
            // Unknown or malformed worker events are dropped, never rendered.
            if (isJobEventV1(record)) this.deliver(jobId, record);
            break;
          }
          case 'result':
            this.complete(jobId, msg.result);
            break;
          case 'error':
            this.fail(jobId, msg.message);
            break;
          case 'cancelled':
            this.cancelComplete(jobId);
            break;
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        void this.fallback(id, `Worker failed; continuing inline (${e.message || 'worker error'}).`);
      };
      const message: WorkerRequest = {
        kind: 'run', id: internalId, request: toWorkerRequest(request),
      };
      worker.postMessage(message);
    } catch (err) {
      void this.fallback(id, `Worker could not start: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { id, status: 'queued', events_url: '' };
  }

  async status(id: string): Promise<JobStateV1> {
    const job = this.jobs.get(id);
    if (!job) return failure('unknown worker job');
    const last = job.events[job.events.length - 1];
    const status = last?.event === 'complete' ? 'succeeded'
      : last?.event === 'failed' ? 'failed'
        : last?.event === 'cancelled' ? 'cancelled'
          : last?.event === 'queued' ? 'queued' : 'running';
    return {
      id, status, request: this.pendingRequests.get(id) ?? {},
      created: last?.created ?? Date.now(), updated: last?.created ?? Date.now(),
      error: last?.event === 'failed' ? String(last.data.error ?? 'worker failed') : null,
    };
  }

  async cancel(id: string): Promise<void> {
    const job = this.jobs.get(id);
    if (!job || job.terminal) return;
    job.cancelled = true;
    if (job.worker) {
      const message: WorkerRequest = { kind: 'cancel', id: job.internalId };
      job.worker.postMessage(message);
    }
    // If the worker failed before the cancellation arrived, fallback() will
    // observe the flag and resolve the inline promise as cancelled.
  }

  subscribe(id: string, after: number, onEvent: (record: JobEventV1) => void): () => void {
    const job = this.jobs.get(id);
    if (!job) return () => {};
    job.listeners.add(onEvent);
    for (const record of job.events) if (record.id > after) onEvent(record);
    return () => job.listeners.delete(onEvent);
  }

  async result(id: string): Promise<unknown> {
    const job = this.jobs.get(id);
    if (!job) return failure('unknown worker job');
    return job.result;
  }

  async artifact(): Promise<ArtifactResult> {
    return failure('offline worker mode has no server artifacts');
  }

  dispose(): void {
    for (const job of this.jobs.values()) {
      job.cancelled = true;
      job.worker?.terminate();
      job.worker = undefined;
    }
  }
}

// ── Local loopback SSE transport ──────────────────────────────────────────────

type EventSourceFactory = (url: string) => EventSource;

export class SseTransport implements JobTransport {
  readonly kind = 'su2-wedge' as const;

  constructor(
    private readonly base = '/v1',
    private readonly options: {
      fetchImpl?: typeof fetch;
      eventSource?: EventSourceFactory;
      timeoutMs?: number;
    } = {},
  ) {}

  private get timeoutMs(): number {
    return this.options.timeoutMs ?? 30_000;
  }

  async submit(request: JobRequestV1, signal?: AbortSignal): Promise<SubmitReceiptV1> {
    if (!isSu2WedgeJobV1(request)) {
      return failure('SseTransport accepts only su2-wedge jobs');
    }
    const body = JSON.stringify(toServerBody(request as Su2WedgeJobV1));
    // The key is derived from the exact body bytes the server hashes. A retry
    // with a different body gets a different key, so it cannot replay a stale
    // response under the same key.
    const key = await sha256(body);
    const response = await fetchWithTimeout(
      `${this.base}/jobs`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body,
      },
      this.timeoutMs,
      signal,
      this.options.fetchImpl ?? fetch,
    );
    await assertOk(response);
    const receipt = parseSubmitReceipt(await readJson(response));
    if (!receipt) return failure('malformed submit response');
    return receipt;
  }

  async status(id: string, signal?: AbortSignal): Promise<JobStateV1> {
    const response = await fetchWithTimeout(
      `${this.base}/jobs/${encodeURIComponent(id)}`,
      {}, this.timeoutMs, signal, this.options.fetchImpl ?? fetch,
    );
    await assertOk(response);
    const state = parseJobState(await readJson(response));
    if (!state) return failure('malformed job state');
    return state;
  }

  async cancel(id: string, signal?: AbortSignal): Promise<void> {
    const response = await fetchWithTimeout(
      `${this.base}/jobs/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' }, this.timeoutMs, signal, this.options.fetchImpl ?? fetch,
    );
    await assertOk(response);
  }

  subscribe(id: string, after: number, onEvent: (record: JobEventV1) => void): () => void {
    const factory = this.options.eventSource ?? ((url: string) => new EventSource(url));
    const source = factory(
      `${this.base}/jobs/${encodeURIComponent(id)}/events?last_event_id=${after}`,
    );
    const handler = (e: MessageEvent<string>) => {
      const parsed = parseServerEvent({
        id: e.lastEventId || undefined,
        event: e.type,
        data: (() => { try { return JSON.parse(e.data); } catch { return null; } })(),
        created: Date.now(),
      });
      if (parsed) onEvent(parsed);
    };
    for (const name of SERVER_JOB_EVENTS) source.addEventListener(name, handler as EventListener);
    return () => {
      for (const name of SERVER_JOB_EVENTS) source.removeEventListener(name, handler as EventListener);
      source.close();
    };
  }

  async result(id: string, signal?: AbortSignal): Promise<ArtifactDescriptorV1> {
    const deadline = Date.now() + Math.max(this.timeoutMs, 60_000);
    while (Date.now() < deadline) {
      const state = await this.status(id, signal);
      if (state.status === 'failed') failure(state.error ?? 'job failed');
      if (state.status === 'cancelled') failure('job cancelled');
      if (state.status === 'succeeded') {
        // The descriptor comes from the replayed event log, not a one-shot
        // stream, so a reconnect cannot miss it.
        const records = await this.replay(id);
        const artifact = records.find((r) => r.event === 'artifacts');
        const descriptor = artifact ? parseArtifactDescriptor(artifact.data) : null;
        if (!descriptor) return failure('succeeded job has no valid artifact descriptor');
        return descriptor;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return failure('job result timed out');
  }

  private async replay(id: string): Promise<JobEventV1[]> {
    const url = `${this.base}/jobs/${encodeURIComponent(id)}/events?last_event_id=0`;
    // A one-shot replay is read with fetch so the caller can parse every frame
    // even when the long-lived SSE stream has already ended.
    const response = await fetchWithTimeout(
      url, {}, this.timeoutMs, undefined, this.options.fetchImpl ?? fetch,
    );
    await assertOk(response);
    const text = await response.text();
    const out: JobEventV1[] = [];
    for (const block of text.split('\n\n')) {
      const eventLine = block.split('\n').find((l) => l.startsWith('event: '));
      const idLine = block.split('\n').find((l) => l.startsWith('id: '));
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (!eventLine || !idLine || !dataLine) continue;
      try {
        const record = parseServerEvent({
          id: idLine.slice(4).trim(),
          event: eventLine.slice(7).trim(),
          data: JSON.parse(dataLine.slice(6)),
        });
        if (record) out.push(record);
      } catch { /* malformed frames are dropped, never guessed */ }
    }
    return out;
  }

  async artifact(
    id: string,
    name: string,
    expectedSha256?: string,
    signal?: AbortSignal,
  ): Promise<ArtifactResult> {
    if (!['manifest.json', 'aeroforge-run.zip', 'aeroforge-run.zip.sha256', 'api-runner.log'].includes(name)) {
      return failure('artifact name is not allowlisted');
    }
    const response = await fetchWithTimeout(
      `${this.base}/jobs/${encodeURIComponent(id)}/artifacts/${encodeURIComponent(name)}`,
      {}, this.timeoutMs, signal, this.options.fetchImpl ?? fetch,
    );
    await assertOk(response);
    const blob = await response.blob();
    const digest = await sha256(blob);
    const verified = expectedSha256 === undefined || digest === expectedSha256;
    return { name, blob, sha256: digest, verified };
  }
}
