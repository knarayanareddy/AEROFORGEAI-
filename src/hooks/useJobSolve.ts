// Transport-agnostic job hook. It consumes the shared job contract and never
// decides what a result means: the caller maps events and results to its own UI.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isTerminalStatusV1,
  type JobEventV1,
  type JobRequestV1,
  type JobStateV1,
} from '../lib/jobContract';
import type { ArtifactResult, JobTransport, TransportMode } from '../lib/jobTransports';

export type JobSolveStatus =
  | 'idle' | 'queued' | 'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled';

export interface JobSolveState {
  status: JobSolveStatus;
  events: JobEventV1[];
  progress: number;
  result: unknown;
  error: string | null;
  mode: TransportMode;
  jobId: string | null;
  artifacts: ArtifactResult | null;
}

const INITIAL: JobSolveState = {
  status: 'idle', events: [], progress: 0, result: null, error: null,
  mode: 'worker', jobId: null, artifacts: null,
};

const MAX_EVENTS = 80;

export function useJobSolve(transport: JobTransport, mode: TransportMode) {
  const [state, setState] = useState<JobSolveState>({ ...INITIAL, mode });
  const runIdRef = useRef(0);
  const stopRef = useRef<(() => void) | null>(null);
  const activeJobRef = useRef<string | null>(null);
  const transportRef = useRef(transport);
  transportRef.current = transport;

  useEffect(() => () => {
    stopRef.current?.();
    const activeJob = activeJobRef.current;
    if (activeJob) void transportRef.current.cancel(activeJob);
    (transportRef.current as { dispose?: () => void }).dispose?.();
  }, []);

  const run = useCallback(async (request: JobRequestV1) => {
    const id = ++runIdRef.current;
    const active = transportRef.current;
    stopRef.current?.();
    const previousJob = activeJobRef.current;
    activeJobRef.current = null;
    if (previousJob) void active.cancel(previousJob);
    setState({ ...INITIAL, mode, status: 'queued' });
    try {
      const receipt = await active.submit(request);
      if (id !== runIdRef.current) {
        // A submit can resolve after a newer run replaced it. Do not leave an
        // unobserved worker/API job running in the background.
        void active.cancel(receipt.id);
        return;
      }
      activeJobRef.current = receipt.id;
      setState((s) => ({ ...s, jobId: receipt.id, status: 'queued' }));

      stopRef.current = active.subscribe(receipt.id, 0, (record) => {
        if (id !== runIdRef.current) return;
        setState((s) => {
          if (s.events.length && record.id <= s.events[s.events.length - 1].id) return s;
          let status = s.status;
          if (record.event === 'queued') status = 'queued';
          else if (record.event === 'running') status = 'running';
          else if (s.status === 'queued') status = 'running';
          else if (record.event === 'succeeded') status = 'succeeded';
          else if (record.event === 'cancelled') status = 'cancelled';
          else if (record.event === 'failed') {
            status = 'failed';
          }
          return {
            ...s,
            status,
            events: [...s.events.slice(-(MAX_EVENTS - 1)), record],
            progress: record.event === 'progress' && typeof record.data.fraction === 'number'
              ? Math.min(1, Math.max(0, record.data.fraction as number))
              : s.progress,
            error: record.event === 'failed'
              ? String(record.data.error ?? record.data.detail ?? 'job failed')
              : s.error,
          };
        });
      });

      const value = await active.result(receipt.id);
      if (id !== runIdRef.current) return;
      activeJobRef.current = null;
      setState((s) => ({
        ...s,
        status: s.status === 'cancelled' ? 'cancelled' : 'succeeded',
        result: value,
      }));
    } catch (err) {
      if (id !== runIdRef.current) return;
      activeJobRef.current = null;
      const message = err instanceof Error ? err.message : String(err);
      setState((s) => ({ ...s, status: 'failed', error: message }));
    }
  }, [mode]);

  const cancel = useCallback(async () => {
    const current = state.jobId;
    if (!current) return;
    try {
      await transportRef.current.cancel(current);
      setState((s) => (s.status === 'queued' || s.status === 'running'
        ? { ...s, status: 'cancelled' } : s));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setState((s) => ({ ...s, error: message }));
    }
  }, [state.jobId]);

  const downloadArtifact = useCallback(async (
    name: string,
    expectedSha256?: string,
  ): Promise<ArtifactResult> => {
    if (!state.jobId) throw new Error('no job to download from');
    return transportRef.current.artifact(state.jobId, name, expectedSha256);
  }, [state.jobId]);

  const sync = useCallback(async () => {
    if (!state.jobId) return null;
    const next: JobStateV1 = await transportRef.current.status(state.jobId);
    if (isTerminalStatusV1(next.status) && next.status !== state.status) {
      setState((s) => ({ ...s, status: next.status, error: next.error ?? s.error }));
    }
    return next;
  }, [state.jobId, state.status]);

  return { ...state, run, cancel, downloadArtifact, sync };
}
