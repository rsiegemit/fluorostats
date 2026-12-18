// The live preview of the open stack: debounced, one at a time, newest wins.

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import type { AnalysisId, DepthOut, PreviewOut } from "@/api/types";
import { recall, remember } from "@/lib/eta";
import { createPreviewScheduler } from "./scheduler";
import { requestKey, type PreviewRequest } from "./requests";

export interface PreviewResult {
  kind: AnalysisId;
  out: PreviewOut | DepthOut;
}

/** A depth profile, rather than what a preview found in the stack (`PreviewOut`). */
export const isProfile = (out: PreviewOut | DepthOut): out is DepthOut => "profile" in out;

interface PreviewState {
  /** Newest successful result (kept, dimmed, while the next one computes). */
  result: PreviewResult | null;
  /** The request that produced `result`. */
  resultRequest: PreviewRequest | null;
  error: unknown;
  /** When the running computation started (ms since epoch), or null when idle. */
  startedAt: number | null;
  /** How long it is expected to take (s), from earlier previews on this computer; null when unknown. */
  expected: number | null;
  /** Whether `expected` was timed on a preview of this analysis here (else it is the size's guess). */
  timed: boolean;
}

const EMPTY: PreviewState = { result: null, resultRequest: null, error: null, startedAt: null, expected: null, timed: false };

/** Durations are remembered per settings, per analysis and stack, and per analysis for stacks not previewed yet. */
const settingsKey = (req: PreviewRequest) => `preview:${requestKey(req)}`;
const stackKey = (req: PreviewRequest) => `preview:${req.kind}:${String(req.body.path ?? "")}`;
const timingKeys = (req: PreviewRequest) => [settingsKey(req), stackKey(req), `preview:${req.kind}`];
/** How long `req` should take: as a preview with these very settings took here (`timed`); for a stack not previewed
    here yet, as its analysis took on others, else `guess`. Unknown (null) when the stack was previewed with other
    settings only: a preset can take minutes where the defaults took seconds (HT-29: 3 min, said as "about 10 s left"). */
function expectedFor(req: PreviewRequest, guess: number | null): { expected: number | null; timed: boolean } {
  const same = recall(settingsKey(req));
  if (same !== null) return { expected: same, timed: true };
  if (recall(stackKey(req)) !== null) return { expected: null, timed: false };
  const analysis = recall(`preview:${req.kind}`);
  return analysis !== null ? { expected: analysis, timed: true } : { expected: guess, timed: false };
}

const run = (req: PreviewRequest): Promise<PreviewResult> => api.preview(req.kind, req.body).then((out) => ({ kind: req.kind, out }));

/**
 * Previews `request` ~400 ms after it last changed. `scope` names what results
 * belong to (stack + analysis): when it changes, old results are dropped.
 * `guess` is how long it should take (s) before any preview of it was timed here.
 * Returns the state and `update()` to run now.
 */
export function usePreview(request: PreviewRequest | null, scope: string, onResult?: (r: PreviewResult, req: PreviewRequest) => void, guess: number | null = null) {
  const [state, setState] = useState<PreviewState>(EMPTY);
  const started = useRef(0);
  const onResultRef = useRef(onResult);
  const guessRef = useRef(guess);
  useEffect(() => {
    onResultRef.current = onResult;
    guessRef.current = guess;
  }, [onResult, guess]);

  const scheduler = useMemo(
    () =>
      createPreviewScheduler<PreviewRequest, PreviewResult>({
        run,
        onStart: (req) => {
          started.current = Date.now();
          setState((s) => ({ ...s, startedAt: started.current, ...expectedFor(req, guessRef.current) }));
        },
        onResult: (result, req) => {
          const took = (Date.now() - started.current) / 1000;
          for (const k of timingKeys(req)) remember(k, took);
          setState({ result, resultRequest: req, error: null, startedAt: null, expected: null, timed: false });
          onResultRef.current?.(result, req);
        },
        onError: (error) => setState((s) => ({ ...s, error, startedAt: null })),
      }),
    [],
  );

  // A new stack or analysis: forget what belonged to the old one.
  useEffect(() => {
    scheduler.cancel();
    setState(EMPTY);
  }, [scope, scheduler]);

  const key = requestKey(request);
  const latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    if (latest.current) scheduler.request(latest.current);
    else {
      // Nothing to preview any more: a running computation's answer will be
      // dropped, so stop showing "Computing…" for it.
      scheduler.cancel();
      setState((s) => (s.startedAt === null ? s : { ...s, startedAt: null }));
    }
  }, [key, scope, scheduler]);

  useEffect(() => () => scheduler.cancel(), [scheduler]);

  const update = () => {
    if (latest.current) scheduler.request(latest.current, true);
  };
  // what is shown is of other settings than those asked for: computing them, or they failed (dimmed and said, never passed off as theirs)
  const stale = !!state.result && (state.startedAt !== null || requestKey(state.resultRequest) !== key);
  return { ...state, computing: state.startedAt !== null, stale, update };
}
