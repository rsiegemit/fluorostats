import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { ICON } from "@/components/icon";
import clsx from "clsx";
import type { Job } from "@/api/types";
import { Button, IconButton } from "@/components";
import { resultsHref } from "./jobModel";
import { openWords } from "./JobRow";
import { useRunLabel } from "./runLabel";
import s from "./JobToasts.module.css";

export interface Toast {
  key: string;
  job: Job;
}

const LIFETIME_MS = { ok: 7000, error: 14000 };
const MAX_TOASTS = 3;

/** How a run ended, after its title: "finished", "failed", "was stopped", "stopped part-way". */
export const endWord = (job: Job) =>
  job.status === "succeeded" ? "finished" : job.status === "failed" ? "failed" : job.status === "cancelled" ? "was stopped" : "stopped part-way";

/** Finish notifications, newest last. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((job: Job) => {
    setToasts((t) => [...t.filter((x) => x.job.id !== job.id), { key: `${job.id}:${job.status}`, job }].slice(-MAX_TOASTS));
  }, []);
  const dismiss = useCallback((key: string) => setToasts((t) => t.filter((x) => x.key !== key)), []);
  return { toasts, push, dismiss };
}

/** The newest run's end, one line in the top bar beside the runs button ("Gel A dextran finished — Open results"; a
    failure's error read with it and shown on hover): never a card over the inspector or a chart. Dismissed, the one
    before it shows. */
export function JobToasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (key: string) => void }) {
  const newest = toasts.at(-1);
  return (
    <div className={s.region} role="status" aria-live="polite">
      {newest && <JobToast key={newest.key} toast={newest} onDismiss={() => onDismiss(newest.key)} />}
    </div>
  );
}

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
      <p className={s.line} title={`${title} ${verb}${error ? `: ${error}` : ""}`}>
        <strong>{title}</strong>
        <span className={s.verb}>{` ${verb}`}</span>
        {error && <span className="visually-hidden">{`: ${error}`}</span>}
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
