import { forwardRef, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowRight, Check, CircleAlert, History } from "lucide-react";
import { ICON, ICON_LG, ICON_STRONG } from "@/components/icon";
import { useJobs } from "@/api/hooks";
import type { Job } from "@/api/types";
import { Badge, Button, ProgressRing, Tooltip, usePopoverDismissal, usePopoverPosition } from "@/components";
import {
  isActive,
  lastEnded,
  lastRunText,
  progress,
  progressText,
  remainingText,
  sortJobs,
  statusLabel,
  statusTone,
} from "./jobModel";
import { JobsList } from "./JobsList";
import { todayText, topRuns, useJobNoun } from "./runLabel";
import { JobToasts } from "./JobToasts";
import { useCancelJob } from "./useCancelJob";
import { useFinishToasts } from "./useFinishToasts";
import { useLiveJobs } from "./useJobStream";
import { useNow } from "./useNow";
import s from "./JobsIndicator.module.css";

const RECENT = 8;

/** How long the pill stays after the last run ends. */
const LINGER_MS = 4000;

/** Whether anything ran within the last LINGER_MS (the pill lingers, then goes). */
function useLingering(busy: boolean): boolean {
  const [linger, setLinger] = useState(false);
  const was = useRef(busy);
  useEffect(() => {
    if (was.current && !busy) {
      setLinger(true);
      const t = window.setTimeout(() => setLinger(false), LINGER_MS);
      was.current = busy;
      return () => window.clearTimeout(t);
    }
    was.current = busy;
  }, [busy]);
  return busy || linger;
}

interface RunsPillProps {
  running: Job[];
  queued: Job[];
  /** The run that ended last: once nothing runs, the pill says how it ended. */
  last?: Job | null;
  now: number;
  open: boolean;
  onToggle: () => void;
}

/** How the last run ended, once nothing runs: its state, an icon, and how far a run that did not finish got. */
function ended(last: Job | null | undefined, noun: (job: Job) => string) {
  const status = last?.status ?? "succeeded";
  const ok = status === "succeeded";
  const tone = statusTone(status);
  const endClass = tone === "error" ? s.endError : tone === "warn" ? s.endWarn : s.endNeutral;
  const icon = ok ? <Check {...ICON_STRONG} className={s.done} aria-hidden="true" /> : <CircleAlert {...ICON_STRONG} className={endClass} aria-hidden="true" />;
  return { label: statusLabel(status), icon, partial: !ok && last && last.done > 0 ? progressText(last, noun(last)) : "" };
}

/** The pill while runs go (and briefly after): a brass ring, or how the last run ended; the state, and the time left. */
export const RunsPill = forwardRef<HTMLButtonElement, RunsPillProps>(function RunsPill({ running, queued, last, now, open, onToggle }, ref) {
  const lead = running[0];
  const busy = running.length + queued.length > 0;
  const noun = useJobNoun();
  const end = ended(last, noun);
  return (
    <button ref={ref} type="button" className={clsx(s.trigger, open && s.open)} aria-expanded={open} aria-haspopup="dialog" aria-describedby={busy ? "runs-summary" : undefined} onClick={onToggle}>
      {busy && (
        <span id="runs-summary" hidden>
          {summary(running, queued, noun)}
        </span>
      )}
      {/* the name is what the pill shows, after what it is (WCAG 2.5.3) */}
      <span className="visually-hidden">Runs: </span>
      {/* done is a check, not a full ring (which reads as empty or still loading) */}
      {busy ? <ProgressRing fraction={lead ? progress(lead).fraction : null} /> : end.icon}
      {/* in a narrow window (200 % zoom and up) the ring alone shows, its words read but not drawn, so the pill
          never covers the workspaces beside it */}
      <span className={s.words}>{busy ? (lead ? "Running" : "Waiting") : end.label}</span>
      {lead && <span className={clsx(s.left, s.words)}>{remainingText(lead, now) || progressText(lead, noun(lead))}</span>}
      {!busy && end.partial && <span className={clsx(s.left, s.words)}>{end.partial}</span>}
      {moreText(running, queued) && (
        <span className={clsx(s.more, s.words)} aria-hidden="true">
          {moreText(running, queued)}
        </span>
      )}
    </button>
  );
});

/**
 * The ref for the Runs button, kept in `button`: when a run starts or ends and the quiet button and the pill trade
 * places under the user's focus, the one that comes in takes the focus, so a key pressed next still opens the list.
 * (A ref is let go before its element leaves the page, and given to the new one after it is in.)
 */
function useKeptFocus(button: { current: HTMLButtonElement | null }) {
  const held = useRef(false);
  return useCallback(
    (el: HTMLButtonElement | null) => {
      if (el === null) held.current = !!button.current && document.activeElement === button.current;
      else if (held.current) {
        held.current = false;
        el.focus({ preventScroll: true });
      }
      button.current = el;
    },
    [button],
  );
}

/** The top bar's jobs pill: shown only while analyses run (and briefly after), with a
 * brass ring and the time left; it opens the list of runs. A notice says when one finishes. */
export function JobsIndicator() {
  const { data: jobs, isPending, isError } = useJobs();
  useLiveJobs(jobs);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const trigger = useKeptFocus(button);
  const { toasts, dismiss } = useFinishToasts(jobs);
  const now = useNow();

  const sorted = sortJobs(jobs ?? []);
  const running = sorted.filter((j) => j.status === "running");
  const queued = sorted.filter((j) => j.status === "queued");
  const active = running.length + queued.length > 0;
  const lingering = useLingering(active);
  // one finish chip: while the finish notice says how the run ended, the pill does not say it again
  const busy = active || (lingering && toasts.length === 0);
  // opened from the pill, the pill stays while the list is open; opened from the quiet button, that button stays
  const [fromPill, setFromPill] = useState(false);
  const shown = busy || (open && fromPill);
  const toggle = () => {
    setFromPill(busy);
    setOpen((o) => !o);
  };
  // a pill that went away as the list closed (its run ended meanwhile) hands focus to the button in its place
  const closing = useRef(false);
  useEffect(() => {
    if (open) closing.current = true;
    else if (closing.current) {
      closing.current = false;
      if (!document.activeElement || document.activeElement === document.body) button.current?.focus();
    }
  }, [open, shown]);

  return (
    <>
      {!shown && (
        <Tooltip content="Runs so far">
          <button ref={trigger} type="button" className={s.quietTrigger} aria-expanded={open} aria-haspopup="dialog" aria-label="Runs" onClick={toggle}>
            <History {...ICON_LG} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      {shown && <RunsPill ref={trigger} running={running} queued={queued} last={lastEnded(sorted)} now={now} open={open} onToggle={toggle} />}
      {open && (
        <JobsPopover
          anchor={button}
          all={sorted}
          jobs={topRuns(sorted).slice(0, RECENT)}
          total={topRuns(sorted).length}
          loading={isPending}
          failed={isError}
          onClose={() => setOpen(false)}
        />
      )}
      <JobToasts toasts={toasts} onDismiss={dismiss} />
    </>
  );
}

/** After the lead run: "and 1 more" running beside it, "· 2 waiting" behind it; nothing when it is alone. */
export function moreText(running: Job[], queued: Job[]): string {
  const others = Math.max(0, running.length - 1);
  const waiting = running.length ? queued.length : Math.max(0, queued.length - 1);
  return [others ? `and ${others} more` : "", waiting ? `· ${waiting} waiting` : ""].filter(Boolean).join(" ");
}

function summary(running: Job[], queued: Job[], noun: (job: Job) => string) {
  const parts = [];
  if (running[0]) parts.push(`${running[0].label}, ${progressText(running[0], noun(running[0]))}`);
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
  const now = useNow();
  const { cancelling, cancelError, cancel } = useCancelJob();
  usePopoverDismissal(panel, anchor, onClose);

  const open = (path: string) => {
    onClose();
    navigate(path);
  };
  const active = jobs.filter((j) => isActive(j.status)).length;
  const last = lastEnded(topRuns(all));
  const today = todayText(all);

  return (
    <div
      ref={panel}
      className={s.popover}
      role="dialog"
      aria-label="Runs"
      tabIndex={-1}
      style={pos ? { top: pos.top, right: pos.right } : { visibility: "hidden" }}
    >
      <div className={s.head}>
        <h2 className={s.title}>Runs</h2>
        {active > 0 && <Badge tone="accent">{active} active</Badge>}
      </div>
      {active === 0 && last && (
        <p className={s.idle}>
          <span className={clsx(s.dot, s[statusTone(last.status)])} aria-hidden="true" />
          <span>{lastRunText(last)}</span>
          {today && <span className={s.today}>{today}</span>}
        </p>
      )}
      <JobsList jobs={jobs} all={all} loading={loading} failed={failed} now={now} cancelling={cancelling} cancelError={cancelError} onCancel={cancel} onOpen={open} />
      <div className={s.foot}>
        <Button variant="quiet" size="sm" icon={<ArrowRight {...ICON} />} onClick={() => open("/results")}>
          {total > RECENT ? `All ${total} runs in Results` : "Open Results"}
        </Button>
      </div>
    </div>
  );
}
