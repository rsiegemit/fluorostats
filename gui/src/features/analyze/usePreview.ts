// The live preview of the open stack: debounced, one at a time, newest wins.

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import type { DepthOut, PreviewOut } from "@/api/types";
import { createPreviewScheduler } from "./scheduler";
import { requestKey, type PreviewRequest } from "./requests";

export type PreviewResult = { kind: "domains" | "quant3d"; out: PreviewOut } | { kind: "depth"; out: DepthOut };

export interface PreviewState {
  /** Newest successful result (kept, dimmed, while the next one computes). */
  result: PreviewResult | null;
  /** The request that produced `result`. */
  resultRequest: PreviewRequest | null;
  error: unknown;
  /** When the running computation started (ms since epoch), or null when idle. */
  startedAt: number | null;
}

const EMPTY: PreviewState = { result: null, resultRequest: null, error: null, startedAt: null };

function run(req: PreviewRequest): Promise<PreviewResult> {
  if (req.kind === "depth") return api.previewDepth(req.body).then((out) => ({ kind: "depth", out }));
  const call = req.kind === "domains" ? api.previewDomains : api.previewQuant3d;
  return call(req.body).then((out) => ({ kind: req.kind as "domains" | "quant3d", out }));
}

/**
 * Previews `request` ~400 ms after it last changed. `scope` names what results
 * belong to (stack + analysis): when it changes, old results are dropped.
 * Returns the state and `update()` to run now.
 */
export function usePreview(request: PreviewRequest | null, scope: string, onResult?: (r: PreviewResult, req: PreviewRequest) => void) {
  const [state, setState] = useState<PreviewState>(EMPTY);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const scheduler = useMemo(
    () =>
      createPreviewScheduler<PreviewRequest, PreviewResult>({
        run,
        onStart: () => setState((s) => ({ ...s, startedAt: Date.now() })),
        onResult: (result, req) => {
          setState({ result, resultRequest: req, error: null, startedAt: null });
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
  return { ...state, computing: state.startedAt !== null, update };
}
