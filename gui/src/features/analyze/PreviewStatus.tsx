import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components";
import { fmtDuration } from "@/lib/format";
import s from "./AnalyzePanel.module.css";

/** One quiet line: what the preview is doing, how long it took, and "Update preview". */
export function PreviewStatus({ startedAt, seconds, hasResult, failed, onUpdate, paused }: { startedAt: number | null; seconds: number | null; hasResult: boolean; failed: boolean; onUpdate: () => void; paused?: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [startedAt]);

  const text =
    startedAt !== null
      ? `Computing… ${Math.max(0, Math.floor((now - startedAt) / 1000))} s`
      : paused
        ? paused
        : failed
          ? "Preview failed"
          : hasResult && seconds !== null
            ? `Preview took ${fmtDuration(seconds)}`
            : "Updates as you change settings";
  return (
    <div className={s.status}>
      <span className={s.statusText} aria-live="polite">
        {text}
      </span>
      <Button variant="ghost" size="sm" icon={<RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />} onClick={onUpdate} disabled={!!paused}>
        Update preview
      </Button>
      {startedAt !== null && <span className={s.progress} role="progressbar" aria-label="Computing the preview" />}
    </div>
  );
}
