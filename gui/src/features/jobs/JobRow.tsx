import { Badge, ProgressLine } from "@/components";
import { StopRun } from "./StopRun";
import type { Job } from "@/api/types";
import { durationText, fmtWhen, isActive, progress, progressText, remainingText, runStart, jobStatusLabel, jobStatusTone } from "./jobModel";
import { useRunLabel } from "./runLabel";
import { refusalInWords } from "./refusal";
import s from "./JobsIndicator.module.css";

/** Opening a finished run, in words: the run list and the library say it alike. */
export const OPEN_RESULTS = "Open results";

/** What opening a job's row does, in words. */
export const openWords = (job: Job) => (isActive(job.status) ? "Watch progress" : job.status === "succeeded" ? OPEN_RESULTS : "See what happened");

/** One job in the popover: the whole row opens it; a running one can also be stopped. */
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
  const active = isActive(job.status);
  const p = progress(job);
  const duration = durationText(job, now);
  const detail = active ? progressText(job) : fmtWhen(runStart(job));
  const eta = remainingText(job, now);
  return (
    <li className={side ? `${s.item} ${s.itemSide}` : s.item}>
      <div className={s.itemTop}>
        <button type="button" className={s.label} title={job.label} aria-label={`${openWords(job)}: ${label.title}`} onClick={onOpen}>
          {label.title}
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
        <ProgressLine fraction={p.fraction} label={`${job.label}: ${progressText(job)}`} className={s.itemBar} />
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
