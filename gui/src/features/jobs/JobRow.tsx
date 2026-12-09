import { Badge, Button, ProgressLine } from "@/components";
import type { Job } from "@/api/types";
import { durationText, fmtWhen, isActive, progress, progressText, remainingText, statusLabel, statusTone } from "./jobModel";
import { useRunLabel } from "./runLabel";
import s from "./JobsIndicator.module.css";

/** One job in the popover: what it is, its state and what can be done with it. */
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
  const detail = active ? progressText(job) : fmtWhen(job.finished ?? job.created);
  const eta = remainingText(job, now);
  return (
    <li className={s.item}>
      <div className={s.itemTop}>
        <span className={s.label} title={job.label}>
          {label.title}
        </span>
        <Badge tone={statusTone(job.status)}>{statusLabel(job.status)}</Badge>
      </div>
      <div className={s.meta}>
        {label.detail && <span className={s.metaDetail}>{label.detail}</span>}
        {detail && <span>{detail}</span>}
        {duration && <span className={s.num}>{duration}</span>}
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
      <div className={s.itemActions}>
        {active && (
          <Button variant="secondary" size="sm" loading={cancelling} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button variant="quiet" size="sm" onClick={onOpen}>
          {active ? "Watch progress" : job.status === "succeeded" ? "Open results" : "See what happened"}
        </Button>
      </div>
    </li>
  );
}
