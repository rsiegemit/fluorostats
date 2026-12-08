// Live job state: one shared server-sent event stream per job (jobStreams), folded
// into the shared jobs query so every view sees the same state; the jobs list polls
// as a fallback.

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Job } from "@/api/types";
import { emptyStream, isFinal, upsertJob, type StreamState } from "./jobModel";
import { diffIds, JobStreams } from "./jobStreams";

/** The page's streams: at most one connection per job, whoever watches it. */
const streams = new JobStreams((id) => api.jobEvents(id));

/** Keep the jobs query live for every running job (state events update the cache).
 * Only the streams of jobs that started or stopped running are opened or closed. */
export function useLiveJobs(jobs: readonly Job[] | undefined) {
  const queryClient = useQueryClient();
  const held = useRef(new Map<string, () => void>());
  const runningKey = (jobs ?? [])
    .filter((j) => j.status === "running")
    .map((j) => j.id)
    .join(",");

  useEffect(() => {
    const wanted = runningKey ? runningKey.split(",") : [];
    const { open, close } = diffIds(held.current.keys(), wanted);
    close.forEach((id) => {
      held.current.get(id)?.();
      held.current.delete(id);
    });
    open.forEach((id) => {
      const release = streams.subscribe(id, (_state, e) => {
        if (e?.type !== "job") return;
        queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, e.job));
        if (isFinal(e.job.status)) void queryClient.invalidateQueries({ queryKey: keys.jobs });
      });
      held.current.set(id, release);
    });
  }, [runningKey, queryClient]);

  // Release everything only when the indicator goes away.
  useEffect(() => {
    const map = held.current;
    return () => {
      map.forEach((release) => release());
      map.clear();
    };
  }, []);
}

/** One job's live console output and state (Results' log view). A running job shares
 * the indicator's stream, including the log it has already received. */
export function useJobStream(id: string | null, live: boolean): StreamState {
  const [state, setState] = useState<StreamState>(emptyStream);
  const queryClient = useQueryClient();
  // Whether to stream is decided when the job is chosen: a stream that ends keeps its
  // complete log instead of being replaced by a fresh read.
  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    setState(emptyStream);
    if (!id) return;
    if (liveRef.current) {
      return streams.subscribe(id, (next, e) => {
        setState(next);
        if (e?.type === "job") queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, e.job));
      });
    }
    // A finished job: its whole log in one read.
    let stop = false;
    api
      .jobLog(id)
      .then((r) => {
        if (!stop) setState({ ...emptyStream, log: r.text });
      })
      .catch(() => {
        /* no log yet (a job that never started) */
      });
    return () => {
      stop = true;
    };
  }, [id, queryClient]);

  return state;
}
