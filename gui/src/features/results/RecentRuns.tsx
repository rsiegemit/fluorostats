import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import type { Job } from "@/api/types";
import { fmtWhen, resultsHref, runStart, sortJobs, jobStatusLabel } from "@/features/jobs/jobModel";
import { topRuns, useRunLabel } from "@/features/jobs/runLabel";
import { datasetName, fmtDateTime, wordCut } from "@/lib/runName";
import { useFittedWords } from "@/lib/textFit";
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

/** A run's name in two parts, cut at its last " · ": the run, which loses its end first when the row is short, and what sets it
    apart (a sweep's "Surface slices to normalise by 5"), kept whole, so runs of one sweep never read alike (design r3 R3-18). */
export function nameParts(title: string): [string, string] {
  const at = title.lastIndexOf(" · ");
  return at > 0 ? [title.slice(0, at), title.slice(at)] : [title, ""];
}

/** A run's name on its row: the run, cut after a whole word to the room the row has beside what sets it apart (kept whole), so
    every row of one sweep is cut at the same word and a wide row loses none of it; `wordCut`'s count of characters until the
    row has been laid out. The row's button is named by the whole title (`RecentRuns`). */
function RunName({ title }: { title: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const tailRef = useRef<HTMLSpanElement>(null);
  const [head, tail] = nameParts(title);
  const shown = useFittedWords(box, tailRef, head, tail ? wordCut(head) : head);
  return (
    <span ref={box} className={s.name} title={title}>
      <span className={s.head}>{tail ? shown : head}</span>
      <span ref={tailRef} className={s.tail}>
        {tail}
      </span>
    </span>
  );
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
          const line = runDetailLine(job, title, detail, state, alike);
          return (
            <li key={job.id}>
              {/* named by the whole title and its line: a row cut to the room it has names the run in full to a screen reader */}
              <button type="button" className={s.run} aria-label={`${title}. ${line}`} onClick={() => navigate(resultsHref(job.id))}>
                <RunName title={title} />
                <span className={s.detail}>{line}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
