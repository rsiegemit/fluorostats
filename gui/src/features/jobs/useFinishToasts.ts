import { useEffect, useRef } from "react";
import type { Job, JobStatus } from "@/api/types";
import { newlyFinished } from "./jobModel";
import { useToasts } from "./JobToasts";

/** Toasts for jobs that finished since the last snapshot of `jobs`. */
export function useFinishToasts(jobs: Job[] | undefined) {
  const { toasts, push, dismiss } = useToasts();

  // Finish notifications: compare each snapshot with the statuses seen before.
  const seen = useRef<Map<string, JobStatus> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    if (seen.current) newlyFinished(seen.current, jobs).forEach(push);
    seen.current = new Map(jobs.map((j) => [j.id, j.status]));
  }, [jobs, push]);

  return { toasts, dismiss };
}
