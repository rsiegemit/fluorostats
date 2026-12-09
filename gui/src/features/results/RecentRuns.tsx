import { useNavigate } from "react-router-dom";
import type { Job } from "@/api/types";
import { fmtWhen, resultsHref, runStart, sortJobs, statusLabel } from "@/features/jobs/jobModel";
import { topRuns, useRunLabel } from "@/features/jobs/runLabel";
import s from "./RecentRuns.module.css";

/** How many runs the home screen lists (the rest are in Results). */
const RUNS_SHOWN = 5;

/** The latest runs (not their side analyses), each opening in Results: where to come back to. */
export function RecentRuns({ jobs }: { jobs: readonly Job[] }) {
  const navigate = useNavigate();
  const label = useRunLabel();
  const runs = topRuns(sortJobs(jobs)).slice(0, RUNS_SHOWN);
  if (runs.length === 0) return null;
  return (
    <>
      <h2 className={s.title}>Runs</h2>
      <ul className={s.runs} aria-label="Runs">
        {runs.map((job) => {
          const { title, detail } = label(job);
          const state = job.status === "succeeded" ? null : statusLabel(job.status);
          return (
            <li key={job.id}>
              <button type="button" className={s.run} onClick={() => navigate(resultsHref(job.id))}>
                <span className={s.name}>{title}</span>
                <span className={s.detail}>{[detail, state, fmtWhen(runStart(job))].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
