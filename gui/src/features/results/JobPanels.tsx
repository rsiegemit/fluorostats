import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown } from "lucide-react";
import { ICON } from "@/components/icon";
import clsx from "clsx";
import type { Job } from "@/api/types";
import { Button, Notice, ProgressLine } from "@/components";
import { useCommandCatalog } from "@/api/hooks";
import { durationText, errorInWords, failureAdvice, isActive, progress, progressText, remainingText } from "@/features/jobs/jobModel";
import { useNow } from "@/features/jobs/useNow";
import { useJobStream } from "@/features/jobs/useJobStream";
import { isAnalysisId } from "@/lib/analyses";
import { SHORTCUTS } from "@/lib/shortcuts";
import s from "./JobPanels.module.css";

/** A queued or running job: progress and its console output as it arrives. */
export function LivePanel({ job }: { job: Job }) {
  const stream = useJobStream(job.id, isActive(job.status));
  const current = stream.job ?? job;
  const p = progress(current);
  const now = useNow();
  const timing = [durationText(current, now) && `${durationText(current, now)} so far`, remainingText(current, now)].filter(Boolean).join(", ");
  return (
    <div className={s.panel}>
      <div className={s.progress}>
        <div className={s.progressText}>
          <span className={s.big}>{progressText(current)}</span>
          {p.fraction !== null && <span className={s.pct}>{Math.round(p.fraction * 100)} %</span>}
        </div>
        {current.status === "running" && timing && <p className={s.timing}>{timing}</p>}
        <ProgressLine fraction={current.status === "queued" ? null : p.fraction} active={current.status === "running"} label="Run progress" />
        <p className={s.hint}>
          {current.status === "queued"
            ? "Another analysis is running; this one starts when it ends."
            : "You can keep working elsewhere: the top bar shows how long is left, and you will be told when it ends."}
        </p>
      </div>
      <LogView text={stream.log} live={!stream.ended} />
    </div>
  );
}

/** A failed, cancelled or interrupted job: what happened, what to try, and the log's end. */
export function StoppedPanel({ job }: { job: Job }) {
  const stream = useJobStream(job.id, false);
  const navigate = useNavigate();
  const failed = job.status === "failed";
  // a table or stack command's refusal names its settings by their labels, not their options
  const params = useCommandCatalog().data?.find((c) => c.id === job.kind)?.params ?? [];
  return (
    <div className={s.panel}>
      <div className={s.stopped}>
        <Notice
          tone={failed ? "error" : job.status === "interrupted" ? "warn" : "info"}
          title={failed ? "The run failed" : job.status === "cancelled" ? "The run was cancelled" : "The run was interrupted"}
        >
          {failed && job.error && <span className={s.error}>{errorInWords(job.error, params)}</span>}
          <span className={s.advice}>{failureAdvice(job)}</span>
        </Notice>
        <div className={s.actions}>
          {failed && job.record && (
            // a run that skipped some files fails, but recorded what it measured
            <Button variant="primary" size="sm" onClick={() => navigate(`/results?path=${encodeURIComponent(job.output_dir)}`)}>
              Show the results it wrote
            </Button>
          )}
          {isAnalysisId(job.kind) && (
            // only an analysis is set up in Experiment; a table or stack command is not
            <Button variant="secondary" size="sm" onClick={() => navigate("/experiment")}>
              {SHORTCUTS.goExperiment.label}
            </Button>
          )}
        </div>
      </div>
      {stream.log && (
        <>
          <h2 className={s.logTitle}>Log</h2>
          <LogView text={stream.log} live={false} />
        </>
      )}
    </div>
  );
}

/** Console output in monospace; follows new lines unless the reader scrolls up. */
function LogView({ text, live }: { text: string; live: boolean }) {
  const box = useRef<HTMLPreElement>(null);
  const [follow, setFollow] = useState(true);

  useLayoutEffect(() => {
    const el = box.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [text, follow]);

  useEffect(() => {
    if (!live) return;
    setFollow(true);
  }, [live]);

  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  };

  return (
    <div className={s.logWrap}>
      <pre
        ref={box}
        className={clsx(s.log, !text && s.logEmpty)}
        tabIndex={0}
        aria-label="Run log"
        aria-live={live ? "off" : undefined}
        onScroll={onScroll}
      >
        {text || "Waiting for output…"}
      </pre>
      {!follow && text && (
        <Button
          variant="secondary"
          size="sm"
          className={s.jump}
          icon={<ArrowDown {...ICON} />}
          onClick={() => setFollow(true)}
        >
          {live ? "Follow new output" : "Jump to the end"}
        </Button>
      )}
    </div>
  );
}
