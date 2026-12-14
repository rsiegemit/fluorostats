import { Badge, ProgressLine } from "@/components";
import { StopRun } from "./StopRun";
import type { Job } from "@/api/types";
import { durationText, fmtWhen, isActive, progress, progressText, remainingText, runStart, jobStatusLabel, jobStatusTone } from "./jobModel";
import { useJobNoun, useRunLabel } from "./runLabel";
import { refusalInWords } from "./refusal";
import s from "./JobsIndicator.module.css";
import { middleTruncate } from "@/lib/distinctNames";
import { useFittedText } from "@/lib/textFit";
import { useRef } from "react";

/** Opening a finished run, in words: the run list and the library say it alike. */
export const OPEN_RESULTS = "Open results";

/** What opening a job's row does, in words. */
export const openWords = (job: Job) => (isActive(job.status) ? "Watch progress" : job.status === "succeeded" ? OPEN_RESULTS : "See what happened");

/** One job in the popover: the whole row opens it; a running one can also be stopped. */
/** Characters of a run's title a row of the Runs list shows (the popover's width, less its status). */
const ROW_TITLE_CHARS = 40;

/** The characters at the end of a run's title kept whole when it is cut: a sweep's " · Sensitivity 1.3". */
const titleTail = (title: string) => {
  const at = title.lastIndexOf(" · ");
  return at > 0 ? Math.min(title.length - at, ROW_TITLE_CHARS / 2) : 0;
};

/** A run's title within its row, cut in its middle, never its end: a sweep's "· Sensitivity 1.3" tells its runs apart. */
export function rowTitle(title: string): string {
  return middleTruncate(title, ROW_TITLE_CHARS, titleTail(title));
}

export function JobRow({
  job,
  now,
  cancelling,
  onCancel,
  onOpen,
  side = false,
}: {
  job: Job;
  now: number;
  cancelling: boolean;
  onCancel: () => void;
  onOpen: () => void;
  /** A side analysis (a trend, a plan) listed under its run: set in under it. */
  side?: boolean;
}) {
  const label = useRunLabel()(job);
  const noun = useJobNoun()(job);
  const titleRef = useRef<HTMLButtonElement>(null);
  // fitted by pixels to the row as drawn, so the box's own ellipsis never cuts the tail (r13 walk-3 L9)
  const title = useFittedText(titleRef, label.title, titleTail(label.title), rowTitle(label.title));
  const active = isActive(job.status);
  const p = progress(job);
  const duration = durationText(job, now);
  const detail = active ? progressText(job, noun) : fmtWhen(runStart(job));
  const eta = remainingText(job, now);
  return (
    <li className={side ? `${s.item} ${s.itemSide}` : s.item}>
      <div className={s.itemTop}>
        <button ref={titleRef} type="button" className={s.label} title={job.label} aria-label={`${openWords(job)}: ${label.title}`} onClick={onOpen}>
          {title}
        </button>
        <Badge tone={jobStatusTone(job)}>{jobStatusLabel(job)}</Badge>
      </div>
      <div className={s.meta}>
        {label.detail && <span className={s.metaDetail}>{label.detail}</span>}
        {detail && <span>{detail}</span>}
        {duration && <span className={s.num}>{active ? `${duration} elapsed` : duration}</span>}
        {eta && <span>{eta}</span>}
      </div>
      {job.status === "running" && (
        <ProgressLine fraction={p.fraction} label={`${job.label}: ${progressText(job, noun)}`} className={s.itemBar} />
      )}
      {job.status === "failed" && job.error && (
        <p className={s.itemError} title={job.error}>
          {refusalInWords(job.error)}
        </p>
      )}
      {active && (
        <div className={s.itemActions}>
          <StopRun size="sm" label="Stop" loading={cancelling} onStop={onCancel} />
        </div>
      )}
    </li>
  );
}
