import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, ListChecks } from "lucide-react";
import { api } from "@/api/client";
import { keys, useJobs } from "@/api/hooks";
import type { Job, JobStatus } from "@/api/types";
import { Badge, Button, EmptyState, Skeleton } from "@/components";
import {
  isActive,
  lastEnded,
  lastRunText,
  newlyFinished,
  progress,
  progressText,
  resultsHref,
  runsToday,
  sortJobs,
  statusTone,
  upsertJob,
} from "./jobModel";
import { JobRow } from "./JobRow";
import { JobToasts, useToasts } from "./JobToasts";
import { ProgressLine } from "./ProgressLine";
import { useLiveJobs } from "./useJobStream";
import { useNow } from "./useNow";
import s from "./JobsIndicator.module.css";

const RECENT = 8;

/** The top bar's jobs button: quiet when idle, progress while analyses run, a
 * popover of recent jobs, and a notice when one finishes. */
export function JobsIndicator() {
  const { data: jobs, isPending, isError } = useJobs();
  useLiveJobs(jobs);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { toasts, push, dismiss } = useToasts();

  // Finish notifications: compare each snapshot with the statuses seen before.
  const seen = useRef<Map<string, JobStatus> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    if (seen.current) newlyFinished(seen.current, jobs).forEach(push);
    seen.current = new Map(jobs.map((j) => [j.id, j.status]));
  }, [jobs, push]);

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

function JobsPopover({
  anchor,
  all,
  jobs,
  total,
  loading,
  failed,
  onClose,
}: {
  anchor: RefObject<HTMLButtonElement>;
  all: Job[];
  jobs: Job[];
  total: number;
  loading: boolean;
  failed: boolean;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const [cancelling, setCancelling] = useState<Record<string, boolean>>({});
  const [cancelError, setCancelError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [anchor, onClose]);

  const cancel = useCallback(
    async (job: Job) => {
      setCancelling((c) => ({ ...c, [job.id]: true }));
      setCancelError(null);
      try {
        const updated = await api.cancelJob(job.id);
        queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, updated));
      } catch (e) {
        setCancelError(`Could not cancel “${job.label}”: ${e instanceof Error ? e.message : String(e)}. Try again.`);
      } finally {
        setCancelling((c) => ({ ...c, [job.id]: false }));
      }
    },
    [queryClient],
  );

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
      <div className={s.list}>
        {loading ? (
          <div className={s.skeletons}>
            <Skeleton height={44} />
            <Skeleton height={44} />
            <Skeleton height={44} />
          </div>
        ) : failed && jobs.length === 0 ? (
          <EmptyState title="Jobs could not be loaded">
            The FluoroStats server did not answer. Check that it is still running, then reopen this list.
          </EmptyState>
        ) : jobs.length === 0 ? (
          <EmptyState title="No analyses yet">
            Runs you start from Experiment appear here with their progress, and stay listed after they finish.
          </EmptyState>
        ) : (
          <ul className={s.items}>
            {jobs.map((job) => (
              <JobRow
                key={job.id}
                job={job}
                now={now}
                cancelling={!!cancelling[job.id]}
                onCancel={() => void cancel(job)}
                onOpen={() => open(resultsHref(job.id))}
              />
            ))}
          </ul>
        )}
        {cancelError && (
          <p className={s.error} role="alert">
            {cancelError}
          </p>
        )}
      </div>
      <div className={s.foot}>
        <Button variant="ghost" size="sm" icon={<ArrowRight size={14} strokeWidth={1.75} />} onClick={() => open("/results")}>
          {total > RECENT ? `All ${total} runs in Results` : "Open Results"}
        </Button>
      </div>
    </div>
  );
}
