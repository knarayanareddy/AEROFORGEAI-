// React hook driving the Phase 1 solve in a Web Worker.
//
// The worker is inlined by Vite so the production deployment does not need a
// separate worker asset. Browsers can still reject blob workers (for example,
// under a restrictive CSP), so both synchronous construction failures and
// asynchronous worker errors fall back to the inline pipeline.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PipelineEvent, PipelineRequest } from '../lib/phase1Pipeline';
import type { WorkerRequest, WorkerResponse } from '../workers/solver.worker';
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

const INITIAL: Omit<SolveState, 'mode'> = {
  status: 'idle',
  events: [],
  progress: 0,
  result: null,
  error: null,
  elapsedMs: 0,
};

export function useWedgeSolve() {
  const [state, setState] = useState<SolveState>({ ...INITIAL, mode: 'worker' });
  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef(0);
  const startedAtRef = useRef(0);

  // Tear the worker down on unmount so a long solve cannot outlive the view.
  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const runInline = useCallback((request: PipelineRequest, id: number) => {
    if (id !== runIdRef.current) return;
    setState((s) => ({ ...s, mode: 'inline', error: null }));

    void (async () => {
      try {
        // Imported lazily so the worker path does not bundle the pipeline twice.
        const { runPhase1Pipeline } = await import('../lib/phase1Pipeline');
        if (id !== runIdRef.current) return;

        const gen = runPhase1Pipeline({
          ...request,
          onSolveProgress: (p) => {
            if (id !== runIdRef.current) return;
            setState((s) =>
              s.status === 'running'
                ? { ...s, progress: p.iteration / p.maxIterations }
                : s,
            );
          },
        });
        const events: PipelineEvent[] = [];
        for (;;) {
          if (id !== runIdRef.current) return;
          const { value, done } = gen.next();
          if (done) {
            setState((s) =>
              id === runIdRef.current
                ? {
                    ...s,
                    status: s.status === 'cancelled' ? 'cancelled' : 'done',
                    result: value as unknown as Record<string, unknown>,
                    events,
                    elapsedMs: Math.round(performance.now() - startedAtRef.current),
                  }
                : s,
            );
            return;
          }
          events.push(value as PipelineEvent);
        }
      } catch (err) {
        setState((s) =>
          id === runIdRef.current
            ? {
                ...s,
                status: 'failed',
                error: err instanceof Error ? err.message : String(err),
              }
            : s,
        );
      }
    })();
  }, []);

  const cancel = useCallback(() => {
    if (workerRef.current && state.mode === 'worker') {
      const msg: WorkerRequest = { kind: 'cancel', id: runIdRef.current };
      workerRef.current.postMessage(msg);
      return;
    }

    // Inline mode cannot be interrupted mid-solve. Invalidate its run ID so a
    // pending import or a later completion cannot overwrite the cancelled state.
    runIdRef.current += 1;
    setState((s) =>
      s.status === 'running'
        ? {
            ...s,
            status: 'cancelled',
            error:
              'Running inline after a worker is unavailable or failed, so the solve cannot be interrupted ' +
              'mid-iteration. Its result will be discarded.',
          }
        : s,
    );
  }, [state.mode]);

  const run = useCallback((request: PipelineRequest) => {
    const id = ++runIdRef.current;
    startedAtRef.current = performance.now();
    setState({ ...INITIAL, status: 'running', mode: 'worker' });

    let fallbackStarted = false;
    const fallbackToInline = (reason?: string) => {
      if (fallbackStarted || id !== runIdRef.current) return;
      fallbackStarted = true;
      const failedWorker = workerRef.current;
      workerRef.current = null;
      failedWorker?.terminate();
      runInline(request, id);
      if (reason) {
        // Keep the fallback running, but retain a diagnostic for inspection.
        setState((s) => (id === runIdRef.current ? { ...s, error: reason } : s));
      }
    };

    if (typeof Worker !== 'undefined') {
      try {
        if (!workerRef.current) workerRef.current = new SolverWorker();
        const worker = workerRef.current;
        worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
          const msg = e.data;
          if (msg.id !== runIdRef.current) return; // a stale run
          switch (msg.kind) {
            case 'event':
              setState((s) => ({
                ...s,
                events: [...s.events.slice(-60), msg.event],
                progress:
                  msg.event.type === 'progress' && msg.event.fraction !== undefined
                    ? msg.event.fraction
                    : s.progress,
              }));
              break;
            case 'result':
              setState((s) => ({
                ...s,
                status: 'done',
                result: msg.result as Record<string, unknown>,
                elapsedMs: Math.round(performance.now() - startedAtRef.current),
              }));
              break;
            case 'error':
              setState((s) => ({ ...s, status: 'failed', error: msg.message }));
              break;
            case 'cancelled':
              setState((s) => ({ ...s, status: 'cancelled' }));
              break;
          }
        };
        worker.onerror = (e) => {
          e.preventDefault();
          fallbackToInline(`Worker failed; continuing inline (${e.message || 'worker error'}).`);
        };
        const msg: WorkerRequest = { kind: 'run', id, request };
        worker.postMessage(msg);
        return;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        fallbackToInline(`Worker could not start; continuing inline (${reason}).`);
        return;
      }
    }

    fallbackToInline('Web Workers are unavailable; continuing inline.');
  }, [runInline]);

  return { ...state, run, cancel };
}
