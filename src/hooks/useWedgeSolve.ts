// React hook driving the offline wedge solve through the shared job contract.
//
// The worker is inlined by Vite so the production deployment does not need a
// separate worker asset. Browsers can still reject blob workers (for example,
// under a restrictive CSP); WorkerTransport falls back to the inline pipeline
// in that case. The API/SSE transport is a separate, opt-in path.

import { useMemo, useRef } from 'react';
import {
  PIPELINE_EVENTS,
  type JobEventV1,
  type JobRequestV1,
} from '../lib/jobContract';
import { WorkerTransport, type TransportMode } from '../lib/jobTransports';
import { useJobSolve } from './useJobSolve';
import type { PipelineEvent, PipelineRequest } from '../lib/phase1Pipeline';
import SolverWorker from '../workers/solver.worker?worker&inline';

export type SolveStatus = 'idle' | 'running' | 'done' | 'failed' | 'cancelled';

export interface SolveState {
  status: SolveStatus;
  events: PipelineEvent[];
  progress: number;
  result: Record<string, unknown> | null;
  error: string | null;
  elapsedMs: number;
  /** 'worker' when the solve runs off-thread, 'inline' when it does not. */
  mode: 'worker' | 'inline';
}

const STATUS_MAP: Record<string, SolveStatus> = {
  idle: 'idle', queued: 'running', running: 'running', cancelling: 'running',
  succeeded: 'done', failed: 'failed', cancelled: 'cancelled',
};

function asPipelineEvent(record: JobEventV1): PipelineEvent {
  const data = record.data;
  if ((PIPELINE_EVENTS as readonly string[]).includes(record.event)) {
    return {
      type: record.event as PipelineEvent['type'],
      ...(typeof data.stage === 'string' ? { stage: data.stage } : {}),
      ...(typeof data.message === 'string' ? { message: data.message } : {}),
      ...(typeof data.fraction === 'number' ? { fraction: data.fraction } : {}),
      ...(typeof data.data === 'object' && data.data !== null
        ? { data: data.data as Record<string, unknown> }
        : {}),
    };
  }
  if (record.event === 'artifacts') {
    return { type: 'artifact', message: 'engine artifacts available' };
  }
  return { type: 'log', message: String(data.message ?? record.event) };
}

export function useWedgeSolve() {
  const startedAtRef = useRef(0);
  const inlineReasonRef = useRef<string | null>(null);

  const transport = useMemo(() => new WorkerTransport(
    () => new SolverWorker(),
    async (request, onEvent, shouldCancel) => {
      // Imported lazily so the worker path does not bundle the pipeline twice.
      const { runPhase1Pipeline } = await import('../lib/phase1Pipeline');
      const gen = runPhase1Pipeline({
        ...request,
        onSolveProgress: (p) => onEvent('progress', {
          stage: 'solve',
          fraction: p.iteration / p.maxIterations,
          data: { iteration: p.iteration, logResidual: p.logResidual },
        }),
      });
      for (;;) {
        if (shouldCancel()) return null;
        const { value, done } = gen.next();
        if (done) return value;
        const e = value as PipelineEvent;
        onEvent(e.type, e as unknown as Record<string, unknown>);
      }
    },
    (mode: TransportMode, reason?: string) => {
      if (mode === 'inline') inlineReasonRef.current = reason ?? null;
    },
  ), []);

  const job = useJobSolve(transport, 'worker');

  const run = (request: PipelineRequest) => {
    startedAtRef.current = performance.now();
    inlineReasonRef.current = null;
    const typed: JobRequestV1 = {
      schema: 1,
      engine: 'browser-euler',
      parameters: {
        mach: request.mach,
        altitudeM: request.altitudeM,
        wedgeAngleDeg: request.wedgeAngleDeg,
        materialId: request.materialId ?? 'c-c',
        ...(request.nx === undefined ? {} : { nx: request.nx }),
        ...(request.ny === undefined ? {} : { ny: request.ny }),
      },
    };
    void job.run(typed);
  };

  const cancel = () => {
    // Keep the fallback reason visible while cancellation is being delivered;
    // a new run clears it before submitting. Otherwise an inline solve would
    // briefly regress to the "Worker" label during cancellation.
    void job.cancel();
  };

  const inlineError = inlineReasonRef.current
    ? `Worker fallback: ${inlineReasonRef.current}`
    : null;
  // WorkerTransport reports the fallback through a callback, while the job
  // hook owns the rendered state. Derive the public mode from the reason as
  // well as the transport's initial mode so the UI cannot claim a Worker is
  // active after an asynchronous Worker failure.
  const effectiveMode = inlineReasonRef.current || job.mode === 'inline' ? 'inline' : 'worker';

  const state: SolveState = {
    status: STATUS_MAP[job.status] ?? 'idle',
    events: job.events.map(asPipelineEvent).slice(-60),
    progress: job.progress,
    result: (job.result as Record<string, unknown> | null) ?? null,
    error: inlineError ?? job.error,
    elapsedMs: Math.round(performance.now() - startedAtRef.current),
    mode: effectiveMode,
  };

  return { ...state, run, cancel };
}
