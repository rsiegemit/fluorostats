import { useNavigate } from "react-router-dom";
import type { Job } from "@/api/types";
import { fmtWhen, resultsHref, runStart, sortJobs, jobStatusLabel } from "@/features/jobs/jobModel";
import { topRuns, useRunLabel } from "@/features/jobs/runLabel";
import { datasetName, fmtDateTime } from "@/lib/runName";
import s from "./RecentRuns.module.css";

/** How many runs the home screen lists (the rest are in Results). */
const RUNS_SHOWN = 5;

/**
 * A run's second line: what it ran, how it ended, and when. A run whose name another listed run has too (`alike`) is told
 * apart by what it read (its dataset, unless its name says it) and by the date and time it started, never by the day alone.
 */
export function runDetailLine(job: Pick<Job, "source" | "started" | "created">, title: string, detail: string, state: string | null, alike: boolean): string {
  const dataset = alike && job.source ? datasetName(job.source) : null;
  const when = alike ? fmtDateTime(runStart(job)) : fmtWhen(runStart(job));
  return [detail, dataset && !title.includes(dataset) ? dataset : null, state, when].filter(Boolean).join(" · ");
}

/** The latest runs (not their side analyses), each opening in Results: where to come back to. */
export function RecentRuns({ jobs }: { jobs: readonly Job[] }) {
  const navigate = useNavigate();
  const label = useRunLabel();
  const runs = topRuns(sortJobs(jobs)).slice(0, RUNS_SHOWN);
  if (runs.length === 0) return null;
  const titles = runs.map((job) => label(job).title);
  return (
    <>
      <h2 className={s.title}>Runs</h2>
      <ul className={s.runs} aria-label="Runs">
        {runs.map((job, i) => {
          const { title, detail } = label(job);
          const state = job.status === "succeeded" ? null : jobStatusLabel(job);
          const alike = titles.indexOf(title) !== i || titles.lastIndexOf(title) !== i;
          return (
            <li key={job.id}>
              <button type="button" className={s.run} onClick={() => navigate(resultsHref(job.id))}>
                <span className={s.name}>{title}</span>
                <span className={s.detail}>{runDetailLine(job, title, detail, state, alike)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
