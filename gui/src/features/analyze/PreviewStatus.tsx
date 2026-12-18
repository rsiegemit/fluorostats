import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { ICON } from "@/components/icon";
import { IconButton, ProgressLine } from "@/components";
import { ELAPSED_TICK_MS, estimate, fmtRemaining } from "@/lib/eta";
import { fmtDuration } from "@/lib/format";
import s from "./AnalyzePanel.module.css";

/** How long a preview with no estimate runs before the line says it may take minutes. */
const UNKNOWN_SAID_AFTER_S = 15;

/** "Computing… 4 s, about 5 s left": the time left from how long previews took before; "(slower than last)" once it
    has run past a time a preview of this analysis took here (`timed`), never past a guess from the stack's size;
    nothing more when unknown. */
function computingText(elapsed: number, expected: number | null, timed: boolean): string {
  const left = estimate(elapsed, expected).remaining;
  // no grounds for a time left (settings never timed here: a preset can take minutes where the defaults took seconds)
  const unknown = expected === null && elapsed >= UNKNOWN_SAID_AFTER_S ? ", this may take a few minutes" : "";
  const tail = left !== null ? `, ${fmtRemaining(left)}` : timed && expected !== null && expected > 0 && elapsed > expected ? " (slower than last)" : unknown;
  return `Computing… ${Math.floor(elapsed)} s${tail}`;
}

interface PreviewStatusProps {
  startedAt: number | null;
  /** Expected duration (s) from earlier previews; null when unknown. */
  expected: number | null;
  /** Whether `expected` is how long a preview of this analysis took here, not a guess from the stack's size. */
  timed?: boolean;
  seconds: number | null;
  hasResult: boolean;
  failed: boolean;
  onUpdate: () => void;
  paused?: string | null;
}

/** The notebook's context line: what the preview is doing, how long it took or has left, and "Update preview". */
export function PreviewStatus({ startedAt, expected, timed = false, seconds, hasResult, failed, onUpdate, paused }: PreviewStatusProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const t = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
    return () => clearInterval(t);
  }, [startedAt]);

  const elapsed = startedAt === null ? 0 : Math.max(0, (now - startedAt) / 1000);
  const text =
    startedAt !== null
      ? computingText(elapsed, expected, timed)
      : paused
        ? paused
        : failed
          ? "Preview failed"
          : hasResult && seconds !== null
            ? "Up to date"
            : "Live on this stack";
  // how long it took is not news once it is done: it stays on hover only
  const took = startedAt === null && hasResult && seconds !== null ? `The preview took ${fmtDuration(seconds)}` : undefined;
  return (
    <div className={s.status}>
      <span className={s.statusText} aria-live="polite" title={took}>
        {text}
      </span>
      <IconButton size="sm" label="Update preview" shortcut="refreshPreview" icon={<RefreshCw {...ICON} aria-hidden="true" />} onClick={onUpdate} disabled={!!paused} />
      {startedAt !== null && <ProgressLine fraction={estimate(elapsed, expected).fraction} label="Computing the preview" className={s.progress} />}
    </div>
  );
}
