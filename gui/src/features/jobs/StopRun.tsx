import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components";
import { host } from "@/lib/host";
import type { Question } from "@/lib/host/types";
import s from "./StopRun.module.css";

/** What Stop asks first: a stopped run writes no tables, so its stacks are measured again from the start. */
export const STOP_QUESTION: Question = {
  title: "Stop the run?",
  message: "A stopped run writes no tables: running it again measures every stack from the start.",
  ok: "Stop the run",
  cancel: "Keep running",
};

interface StopRunProps {
  onStop: () => void;
  loading?: boolean;
  size?: "sm" | "md";
  /** The button's words (the jobs list's row says just "Stop"). */
  label?: string;
  className?: string;
}

/**
 * Stop, asked first: in the desktop app in the system's own sheet; in a browser in place, the
 * button giving way to the question and its two answers (Keep running focused; Escape keeps it too).
 */
export function StopRun({ onStop, loading, size = "md", label = STOP_QUESTION.ok, className }: StopRunProps) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  const press = async () => {
    const answer = await host.confirm(STOP_QUESTION);
    if (answer === null) setAsking(true);
    else if (answer) onStop();
  };

  if (!asking)
    return (
      <Button size={size} loading={loading} onClick={() => void press()} className={className}>
        {label}
      </Button>
    );
  return (
    <div role="group" aria-label={STOP_QUESTION.title} className={className} onKeyDown={(e) => e.key === "Escape" && setAsking(false)}>
      <Notice>
        <strong>{STOP_QUESTION.title}</strong> {STOP_QUESTION.message}
        <span className={s.answers}>
          <button ref={keep} type="button" className={s.link} onClick={() => setAsking(false)}>
            {STOP_QUESTION.cancel}
          </button>
          <button
            type="button"
            className={s.link}
            onClick={() => {
              setAsking(false);
              onStop();
            }}
          >
            {STOP_QUESTION.ok}
          </button>
        </span>
      </Notice>
    </div>
  );
}
