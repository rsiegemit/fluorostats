import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { ICON } from "@/components/icon";
import clsx from "clsx";
import type { Job } from "@/api/types";
import { Button, IconButton } from "@/components";
import { isIncomplete, resultsHref } from "./jobModel";
import { openWords } from "./JobRow";
import { useRunLabel } from "./runLabel";
import s from "./JobToasts.module.css";

export interface Toast {
  key: string;
  job: Job;
}

// long enough to reach by keyboard and read (a success stays in Runs, too)
const LIFETIME_MS = { ok: 20000, error: 30000 };
const MAX_TOASTS = 3;

/** How a run ended, after its title: "finished", "incomplete" (the word the run's page and list use, r35 app-real F3), "failed", "was stopped", "stopped part-way". */
export const endWord = (job: Job) =>
  job.status === "succeeded" ? "finished" : isIncomplete(job) ? "incomplete" : job.status === "failed" ? "failed" : job.status === "cancelled" ? "was stopped" : "stopped part-way";

/** Finish notifications, newest last. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((job: Job) => {
    setToasts((t) => [...t.filter((x) => x.job.id !== job.id), { key: `${job.id}:${job.status}`, job }].slice(-MAX_TOASTS));
  }, []);
  const dismiss = useCallback((key: string) => setToasts((t) => t.filter((x) => x.key !== key)), []);
  return { toasts, push, dismiss };
}

/** An error's first sentence (the rest is in the notice's tooltip and the run's own page). */
export const firstSentence = (text: string) => text.trim().split(/(?<=[.!?])\s+/)[0] ?? "";

/** The newest run's end, in the top bar beside the runs button: "Run finished · Open results", never a name cut short
    (the run's whole title is read, and shown on hover); a failure's first sentence on a second line. Never a card over
    the inspector or a chart. Dismissed, the one before it shows. Only the sentence is the status region, which stays
    on the page so each new end is read, never the buttons. */
export function JobToasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (key: string) => void }) {
  const newest = toasts.at(-1);
  return (
    <div className={s.region}>
      <span className="visually-hidden" role="status">
        {newest && <EndSentence key={newest.key} job={newest.job} />}
      </span>
      {newest && <JobToast key={newest.key} toast={newest} onDismiss={() => onDismiss(newest.key)} />}
    </div>
  );
}

/** How a run ended, as the status region reads it: its whole name, and a failure's first sentence. */
function EndSentence({ job }: { job: Job }) {
  const title = useRunLabel()(job).title;
  return <>{`${title} ${endWord(job)}${job.status === "failed" && job.error ? `: ${firstSentence(job.error)}` : "."}`}</>;
}

/** What the notice shows of how a run ended: "Run finished", "Run failed", "Run was stopped". */
const endLine = (job: Job) => `Run ${endWord(job)}`;

function JobToast({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const navigate = useNavigate();
  const { job } = toast;
  const ok = job.status === "succeeded";
  const failed = job.status === "failed";
  const [paused, setPaused] = useState(false);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(() => dismissRef.current(), failed ? LIFETIME_MS.error : LIFETIME_MS.ok);
    return () => window.clearTimeout(t);
  }, [paused, failed]);

  const Icon = failed ? CircleAlert : CircleCheck;
  const title = useRunLabel()(job).title;
  const verb = endWord(job);
  const error = failed && job.error ? job.error : null;
  return (
    <div
      className={clsx(s.toast, failed && s.failed)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon {...ICON} className={clsx(s.icon, ok && s.iconOk, failed && s.iconError)} aria-hidden="true" />
      {/* announced by the status above; shown here in short, the whole of it on hover */}
      <p className={s.line} title={`${title} ${verb}${error ? `: ${error}` : ""}`}>
        <span className={s.end}>{endLine(job)}</span>
        {error && <span className={s.reason}>{firstSentence(error)}</span>}
      </p>
      <Button
        size="sm"
        className={s.open}
        onClick={() => {
          onDismiss();
          navigate(resultsHref(job.id));
        }}
      >
        {openWords(job)}
      </Button>
      <IconButton size="sm" className={s.dismiss} label="Dismiss" icon={<X {...ICON} />} onClick={onDismiss} />
    </div>
  );
}
