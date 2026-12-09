import { Badge, Button, ProgressLine } from "@/components";
import type { Job } from "@/api/types";
import { durationText, fmtWhen, isActive, progress, progressText, remainingText, runStart, statusLabel, statusTone } from "./jobModel";
import { useRunLabel } from "./runLabel";
import s from "./JobsIndicator.module.css";

/** What opening a job's row does, in words. */
export const openWords = (job: Job) => (isActive(job.status) ? "Watch progress" : job.status === "succeeded" ? "Open results" : "See what happened");

/** One job in the popover: the whole row opens it; a running one can also be cancelled. */
export function JobRow({
  job,
  now,
  cancelling,
  onCancel,
  onOpen,
}: {
  job: Job;
  now: number;
  cancelling: boolean;
  onCancel: () => void;
  onOpen: () => void;
}) {
  const label = useRunLabel()(job);
  const active = isActive(job.status);
  const p = progress(job);
  const duration = durationText(job, now);
  const detail = active ? progressText(job) : fmtWhen(runStart(job));
  const eta = remainingText(job, now);
  return (
    <li className={s.item}>
      <div className={s.itemTop}>
        <button type="button" className={s.label} title={job.label} aria-label={`${openWords(job)}: ${label.title}`} onClick={onOpen}>
          {label.title}
        </button>
        <Badge tone={statusTone(job.status)}>{statusLabel(job.status)}</Badge>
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
          {job.error}
        </p>
      )}
      {active && (
        <div className={s.itemActions}>
          <Button variant="secondary" size="sm" loading={cancelling} onClick={onCancel}>
            Stop
          </Button>
        </div>
      )}
    </li>
  );
}
