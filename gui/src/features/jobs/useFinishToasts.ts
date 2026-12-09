import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import type { Job, JobStatus } from "@/api/types";
import { newlyFinished, viewedJob } from "./jobModel";
import { useToasts } from "./JobToasts";
import { isInPlace } from "./inPlaceJobs";

/** Toasts for jobs that finished since the last snapshot of `jobs`, except the run on screen (it says so itself). */
export function useFinishToasts(jobs: Job[] | undefined) {
  const { toasts, push, dismiss } = useToasts();
  const location = useLocation();
  const viewing = useRef<string | null>(null);
  viewing.current = viewedJob(location.pathname, location.search);

  // Finish notifications: compare each snapshot with the statuses seen before.
  const seen = useRef<Map<string, JobStatus> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    if (seen.current) newlyFinished(seen.current, jobs).filter((j) => j.id !== viewing.current && !isInPlace(j.id)).forEach(push);
    seen.current = new Map(jobs.map((j) => [j.id, j.status]));
  }, [jobs, push]);

  return { toasts, dismiss };
}
