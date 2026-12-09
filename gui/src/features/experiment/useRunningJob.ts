import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import { projectRemaining } from "@/lib/eta";
import { durationSeconds, isActive, progress, resultsHref } from "@/features/jobs/jobModel";
import { useJobStream } from "@/features/jobs/useJobStream";
import { useNow } from "@/features/jobs/useNow";
import { useRunPlans } from "./runPlan";
import { rememberRun } from "./runEstimate";

/** The run shown on the Running screen: its job, live log and plan, the time left, and
    the step to Results when it finishes while it is on screen. */
export function useRunningJob(jobId: string) {
  const jobs = useJobs();
  const listed = jobs.data?.find((j) => j.id === jobId) ?? null;
  // Stream unless the job is known to have ended: a run just submitted is not listed yet.
  const stream = useJobStream(jobId, !listed || isActive(listed.status));
  const job = stream.job ?? listed;
  const plan = useRunPlans((s) => s.plans[jobId]) ?? null;
  const now = useNow(1000);
  const navigate = useNavigate();

  // Seen running here: when it then succeeds, remember its pace and open Results.
  const watched = useRef(false);
  const status = job?.status;
  useEffect(() => {
    if (!job) return;
    if (isActive(job.status)) watched.current = true;
    else if (job.status === "succeeded" && watched.current) {
      watched.current = false;
      const took = durationSeconds(job, job.finished ?? Date.now() / 1000);
      if (took !== null) rememberRun(job.kind, took, progress(job).done);
      navigate(resultsHref(job.id));
    }
    // the job object changes on every event; only its status matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, navigate]);

  const p = job ? progress(job) : { done: 0, total: null, fraction: null };
  const elapsed = job?.started ? now - job.started : 0;
  const left = job?.status === "running" ? projectRemaining(p.done, p.total, elapsed) : null;
  return { job, plan, log: stream.log, missing: jobs.isSuccess && !job, progress: p, left, now };
}

export type RunningJob = ReturnType<typeof useRunningJob>;
