import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import type { Job, JobStatus } from "@/api/types";
import { host } from "@/lib/host";
import { endOnScreen, newlyFinished } from "./jobModel";
import { endWord, useToasts } from "./JobToasts";
import { isInPlace } from "./inPlaceJobs";
import { useRunLabel } from "./runLabel";
import { APP_NAME } from "@/lib/appName";

/** What the desktop app's notification says under "<run> finished": where to look next, or why it failed. */
export const finishBody = (job: Job) =>
  job.status === "succeeded" ? `Open ${APP_NAME} to see its results.` : job.status === "failed" && job.error ? job.error : `Open ${APP_NAME} to see what it wrote.`;

/** Toasts for jobs that finished since the last snapshot of `jobs`, except a run whose end is on screen (it says so itself: `endOnScreen`);
    and every finished run told to the host, which says so outside the window when the window is not in front. */
export function useFinishToasts(jobs: Job[] | undefined) {
  const { toasts, push, dismiss } = useToasts();
  const location = useLocation();
  const label = useRunLabel();
  const route = useRef({ pathname: "", search: "" });
  route.current = { pathname: location.pathname, search: location.search };
  const onScreen = (j: Job) => endOnScreen(j, route.current.pathname, route.current.search);
  const labelRef = useRef(label);
  labelRef.current = label;
  const onScreenRef = useRef(onScreen);
  onScreenRef.current = onScreen;

  // Finish notifications: compare each snapshot with the statuses seen before.
  const seen = useRef<Map<string, JobStatus> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    if (seen.current) {
      const ended = newlyFinished(seen.current, jobs).filter((j) => !isInPlace(j.id));
      ended.forEach((j) => host.runFinished(j.id, `${labelRef.current(j).title} ${endWord(j)}`, finishBody(j)));
      ended.filter((j) => !onScreenRef.current(j)).forEach(push);
    }
    seen.current = new Map(jobs.map((j) => [j.id, j.status]));
  }, [jobs, push]);

  // a run opened since it ended needs no notice offering to open it
  const shown = toasts.filter((t) => !onScreen(t.job));
  return { toasts: shown.length === toasts.length ? toasts : shown, dismiss };
}
