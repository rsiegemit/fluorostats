import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown } from "lucide-react";
import { ICON } from "@/components/icon";
import clsx from "clsx";
import type { Job } from "@/api/types";
import { Button, Disclosure, Notice, ProgressLine } from "@/components";
import { useCommandCatalog } from "@/api/hooks";
import { durationText, errorInWords, failureAdvice, isActive, progress, progressText, remainingText, stoppedSummary } from "@/features/jobs/jobModel";
import { useJobNoun } from "@/features/jobs/runLabel";
import { useNow } from "@/features/jobs/useNow";
import { useJobStream } from "@/features/jobs/useJobStream";
import { readableLog } from "@/features/experiment/runProgress";
import { runErrorWords } from "@/features/experiment/runErrors";
import { isAnalysisId } from "@/lib/analyses";
import { SHORTCUTS } from "@/lib/shortcuts";
import { APP_NAME } from "@/lib/appName";
import { RunAgain } from "./RunAgain";
import s from "./JobPanels.module.css";

/** A queued or running job: progress and its console output as it arrives. */
export function LivePanel({ job }: { job: Job }) {
  const stream = useJobStream(job.id, isActive(job.status));
  const current = stream.job ?? job;
  const noun = useJobNoun()(job);
  const p = progress(current);
  const now = useNow();
  const timing = [durationText(current, now) && `${durationText(current, now)} so far`, remainingText(current, now)].filter(Boolean).join(", ");
  return (
    <div className={s.panel}>
      <div className={s.progress}>
        <div className={s.progressText}>
          <span className={s.big}>{progressText(current, noun)}</span>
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
      <LogView text={readableLog(stream.log)} live={!stream.ended} />
    </div>
  );
}

/** A Python traceback in a run's log: the run failed on an error inside FluoroStats, said in words above it. */
const TRACEBACK = /^Traceback \(most recent call last\):/m;
/** A refusal of the run's own manifest (files gone, a bad entry): said whole above its log, whose raw lines (each path
    in full) add nothing (r13 walk-2 M1). */
const SAID_WHOLE = /^invalid \w+ manifest:/;

/** A failed, stopped or interrupted job: what happened, what to try, and its log (folded away unless it failed on a
    problem the log explains: a stopped run's log says nothing the summary does not, and a traceback is for a report). */
export function StoppedPanel({ job }: { job: Job }) {
  const stream = useJobStream(job.id, false);
  const noun = useJobNoun()(job);
  const navigate = useNavigate();
  const failed = job.status === "failed";
  const closed = job.status === "interrupted"; // the app closed while it ran
  const stopped = job.status === "cancelled" || closed;
  // a table or stack command's refusal names its settings by their labels, not their options
  const params = useCommandCatalog().data?.find((c) => c.id === job.kind)?.params ?? [];
  return (
    <div className={s.panel}>
      <div className={s.stopped}>
        <Notice
          tone={failed ? "error" : closed ? "warn" : "info"}
          title={failed ? "The run failed" : closed ? `${APP_NAME} closed during the run` : "The run was stopped"}
        >
          {failed && job.error && <span className={s.error}>{isAnalysisId(job.kind) ? runErrorWords(job.error) : errorInWords(job.error, params)}</span>}
          {stopped && <span className={s.error}>{stoppedSummary(job, noun)}</span>}
          <span className={s.advice}>{failureAdvice(job)}</span>
        </Notice>
        <div className={s.actions}>
          {failed && job.record && (
            // a run that skipped some files fails, but recorded what it measured
            <Button variant="primary" size="sm" onClick={() => navigate(`/results?path=${encodeURIComponent(job.output_dir)}`)}>
              Show the results it wrote
            </Button>
          )}
          {closed && <RunAgain job={job} />}
          {isAnalysisId(job.kind) && (
            // only an analysis is set up in Experiment; a table or stack command is not
            <Button variant="secondary" size="sm" onClick={() => navigate("/experiment")}>
              {SHORTCUTS.goExperiment.label}
            </Button>
          )}
        </div>
      </div>
      {stream.log &&
        (failed && !TRACEBACK.test(stream.log) && !SAID_WHOLE.test(job.error ?? "") ? (
          <>
            <h2 className={s.logTitle}>Log</h2>
            <LogView text={readableLog(stream.log)} live={false} />
          </>
        ) : (
          <Disclosure summary="Show log" openSummary="Hide log">
            <LogView text={readableLog(stream.log)} live={false} />
          </Disclosure>
        ))}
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
