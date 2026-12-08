import { useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowRight, ListChecks } from "lucide-react";
import { useJobs } from "@/api/hooks";
import type { Job } from "@/api/types";
import { Badge, Button } from "@/components";
import {
  isActive,
  lastEnded,
  lastRunText,
  progress,
  progressText,
  runsToday,
  sortJobs,
  statusTone,
} from "./jobModel";
import { JobsList } from "./JobsList";
import { JobToasts } from "./JobToasts";
import { ProgressLine } from "./ProgressLine";
import { useCancelJob } from "./useCancelJob";
import { useFinishToasts } from "./useFinishToasts";
import { useLiveJobs } from "./useJobStream";
import { useNow } from "./useNow";
import { usePopoverDismissal, usePopoverPosition } from "./usePopover";
import s from "./JobsIndicator.module.css";

const RECENT = 8;

/** The top bar's jobs button: quiet when idle, progress while analyses run, a
 * popover of recent jobs, and a notice when one finishes. */
export function JobsIndicator() {
  const { data: jobs, isPending, isError } = useJobs();
  useLiveJobs(jobs);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { toasts, dismiss } = useFinishToasts(jobs);

  const sorted = sortJobs(jobs ?? []);
  const running = sorted.filter((j) => j.status === "running");
  const queued = sorted.filter((j) => j.status === "queued");
  const lead = running[0];
  const busy = running.length + queued.length > 0;
  const last = lastEnded(sorted);
  const idleText = last ? lastRunText(last) : undefined;

  return (
    <>
      <button
        ref={button}
        type="button"
        className={clsx(s.trigger, busy && s.busy, open && s.open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={busy ? `Jobs: ${summary(running, queued)}` : idleText ? `Jobs: ${idleText}` : "Jobs"}
        title={busy ? undefined : idleText}
        onClick={() => setOpen((o) => !o)}
      >
        <ListChecks size={15} strokeWidth={1.75} aria-hidden="true" />
        {busy ? (
          <span className={s.live}>
            <span className={s.liveText}>{lead ? progressText(lead) : `${queued.length} queued`}</span>
            <ProgressLine fraction={lead ? progress(lead).fraction : null} active={!!lead} className={s.liveBar} />
          </span>
        ) : (
          <span>Jobs</span>
        )}
        {running.length + queued.length > 1 && (
          <span className={s.more} aria-hidden="true">
            +{running.length + queued.length - 1}
          </span>
        )}
      </button>
      {open && (
        <JobsPopover
          anchor={button}
          all={sorted}
          jobs={sorted.slice(0, RECENT)}
          total={sorted.length}
          loading={isPending}
          failed={isError}
          onClose={() => setOpen(false)}
        />
      )}
      <JobToasts toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

function summary(running: Job[], queued: Job[]) {
  const parts = [];
  if (running[0]) parts.push(`${running[0].label}, ${progressText(running[0])}`);
  if (running.length > 1) parts.push(`${running.length - 1} more running`);
  if (queued.length) parts.push(`${queued.length} queued`);
  return parts.join("; ");
}

interface JobsPopoverProps {
  anchor: RefObject<HTMLButtonElement>;
  all: Job[];
  jobs: Job[];
  total: number;
  loading: boolean;
  failed: boolean;
  onClose: () => void;
}

function JobsPopover({ anchor, all, jobs, total, loading, failed, onClose }: JobsPopoverProps) {
  const panel = useRef<HTMLDivElement>(null);
  const pos = usePopoverPosition(anchor);
  const navigate = useNavigate();
  const now = useNow(1000);
  const { cancelling, cancelError, cancel } = useCancelJob();
  usePopoverDismissal(panel, anchor, onClose);

  const open = (path: string) => {
    onClose();
    navigate(path);
  };
  const active = jobs.filter((j) => isActive(j.status)).length;
  const last = lastEnded(all);
  const today = runsToday(all);

  return (
    <div
      ref={panel}
      className={s.popover}
      role="dialog"
      aria-label="Jobs"
      tabIndex={-1}
      style={pos ? { top: pos.top, right: pos.right } : { visibility: "hidden" }}
    >
      <div className={s.head}>
        <h2 className={s.title}>Jobs</h2>
        {active > 0 && <Badge tone="accent">{active} active</Badge>}
      </div>
      {active === 0 && last && (
        <p className={s.idle}>
          <span className={clsx(s.dot, s[statusTone(last.status)])} aria-hidden="true" />
          <span>{lastRunText(last)}</span>
          {today > 0 && <span className={s.today}>{today === 1 ? "1 run today" : `${today} runs today`}</span>}
        </p>
      )}
      <JobsList jobs={jobs} loading={loading} failed={failed} now={now} cancelling={cancelling} cancelError={cancelError} onCancel={cancel} onOpen={open} />
      <div className={s.foot}>
        <Button variant="ghost" size="sm" icon={<ArrowRight size={14} strokeWidth={1.75} />} onClick={() => open("/results")}>
          {total > RECENT ? `All ${total} runs in Results` : "Open Results"}
        </Button>
      </div>
    </div>
  );
}
