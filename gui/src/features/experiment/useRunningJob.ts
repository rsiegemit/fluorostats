import { useEffect, useRef } from "react";
import { viewWillChange } from "@/lib/focusRescue";
import { useLocation, useNavigate } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import { announce } from "@/components";
import { durationSeconds, isActive, progress, remainingSeconds, resultsHref } from "@/features/jobs/jobModel";
import { useJobStream } from "@/features/jobs/useJobStream";
import { useNow } from "@/features/jobs/useNow";
import { useRunPlans } from "./runPlan";
import { rememberRun } from "./runEstimate";

/** What is announced when a run ends on screen, its samples in the run's own word: "1 image measured" for single 2D
    images, never "1 stack" (r14 walk-4). */
export const finishedWords = (done: number, noun: string) => `Run finished: ${done} ${noun}${done === 1 ? "" : "s"} measured. Results are open.`;

/** The run shown on the Running screen: its job, live log and plan, the time left, and
    the step to Results when it finishes while it is on screen. */
export function useRunningJob(jobId: string) {
  const jobs = useJobs();
  const listed = jobs.data?.find((j) => j.id === jobId) ?? null;
  // Stream unless the job is known to have ended: a run just submitted is not listed yet.
  const stream = useJobStream(jobId, !listed || isActive(listed.status));
  const job = stream.job ?? listed;
  const plan = useRunPlans((s) => s.plans[jobId]) ?? null;
  const noun = plan?.noun ?? "stack";
  const now = useNow();
  const navigate = useNavigate();
  // the Running screen may stay mounted while another view is shown: only on screen does it speak or move on
  const onScreen = useRef(false);
  onScreen.current = useLocation().pathname.startsWith("/experiment");

  // Seen running here: when it then succeeds, remember its pace and open Results.
  const watched = useRef(false);
  const status = job?.status;
  useEffect(() => {
    if (!job) return;
    if (isActive(job.status)) watched.current = true;
    else if (job.status === "succeeded" && watched.current) {
      watched.current = false;
      const took = durationSeconds(job, job.finished ?? Date.now() / 1000);
      const done = progress(job).done;
      if (took !== null) rememberRun(job.kind, took, done);
      // off screen, the top bar's finish notice says it (useFinishToasts)
      if (!onScreen.current) return;
      announce(finishedWords(done, noun));
      viewWillChange();
      navigate(resultsHref(job.id));
    } else if (watched.current) {
      watched.current = false;
      if (onScreen.current) announce(job.status === "failed" ? "The run failed. The reason is on screen." : `The run stopped before every ${noun} was measured.`);
    }
    // the job object changes on every event; only its status matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, navigate]);

  const p = job ? progress(job) : { done: 0, total: null, fraction: null };
  // projected when a stack finishes, then counted down: never stalls or counts up between stacks
  const left = job ? remainingSeconds(job, now) : null;
  return { job, plan, noun, log: stream.log, missing: jobs.isSuccess && !job, progress: p, left, now };
}

export type RunningJob = ReturnType<typeof useRunningJob>;
