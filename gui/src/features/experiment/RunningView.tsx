import { useRef } from "react";
import clsx from "clsx";
import { Check } from "lucide-react";
import { Button, Disclosure, Notice, ProgressLine } from "@/components";
import { seriesVar } from "@/lib/color";
import { failureAdvice } from "@/features/jobs/jobModel";
import { readableLog, runTitle, type StackState, stackStates } from "./runProgress";
import { useCopy } from "@/lib/useCopy";
import type { PlannedStack } from "./runPlan";
import { Thumb } from "./Thumb";
import type { RunningJob } from "./useRunningJob";
import ws from "./ExperimentWorkspace.module.css";
import s from "./Running.module.css";

interface RunningViewProps {
  run: RunningJob;
  /** Leave the run's screen for the conditions it came from. */
  onBack: () => void;
  onResults: () => void;
}

/** The main area while a run goes: each stack's state, and the log folded away. */
export function RunningView({ run, onBack, onResults }: RunningViewProps) {
  const { job, plan, log } = run;
  if (!job) {
    return (
      <section className={ws.sheet} aria-label="Stacks in this run">
        <div className={ws.scroller}>
          <p className={ws.sub}>{run.missing ? "This run is no longer listed." : "Finding the run…"}</p>
          {run.missing && <Button onClick={onBack}>Back to the conditions</Button>}
        </div>
      </section>
    );
  }
  const stacks = plan?.stacks ?? [];
  const states = stackStates(stacks, log, job.status);
  return (
    <section className={ws.sheet} aria-label="Stacks in this run">
      <div className={ws.scroller}>
        <header className={ws.head}>
          <div className={ws.titleBlock}>
            <h1 className={ws.title}>{runTitle(job, stacks.length)}</h1>
            <p className={ws.sub}>{sentenceOf(job.status, job.error)}</p>
          </div>
          <div className={ws.headActions}>
            {job.status === "succeeded" && (
              <Button variant="primary" onClick={onResults}>
                Open the results
              </Button>
            )}
            {(job.status === "failed" || job.status === "cancelled" || job.status === "interrupted") && <Button onClick={onBack}>Back to the conditions</Button>}
          </div>
        </header>
        {job.status === "failed" && (
          <div className={ws.notes}>
            <Notice tone="error">{failureAdvice(job)}</Notice>
          </div>
        )}
        {stacks.length > 0 && (
          <StackTable
            stacks={stacks}
            states={states}
            started={job.started}
            now={run.now}
            channel={plan?.channel ?? 0}
            perStack={run.progress.done ? (run.now - (job.started ?? run.now)) / run.progress.done : null}
          />
        )}
        <RunLog log={log} />
      </div>
    </section>
  );
}

/** The log, folded away: readable lines, and the raw log one click from the clipboard. */
function RunLog({ log }: { log: string }) {
  const { copy, copied, failed } = useCopy();
  return (
    <Disclosure summary="Show log" openSummary="Hide log" className={s.log}>
      <pre className={s.logText} aria-label="Log">
        {log ? readableLog(log) : "Nothing written yet."}
      </pre>
      {log && (
        <Button variant="quiet" size="sm" onClick={() => void copy(log)}>
          {copied ? "Copied" : failed ? "Could not copy" : "Copy raw log"}
        </Button>
      )}
    </Disclosure>
  );
}

function sentenceOf(status: string, error: string | null): string {
  if (status === "running" || status === "queued") return "You can go back to Explore while this runs; Results opens when it finishes.";
  if (status === "succeeded") return "Every stack was measured and the tables are written.";
  if (status === "failed") return error ? `It stopped at: ${error}` : "It stopped before every stack was measured.";
  return "It was stopped before every stack was measured, so no tables were written.";
}

const STATE_TEXT: Record<StackState, string> = {
  measured: "Measured",
  measuring: "Measuring",
  waiting: "Waiting",
  failed: "Failed here",
  notMeasured: "Not measured",
};

/** How far into the run each stack was seen measured (seconds), for the rows seen finish on this screen. */
function useDoneAt(stacks: readonly PlannedStack[], states: readonly StackState[], started: number | null, now: number): (number | null)[] {
  const seen = useRef(new Map<string, number>());
  stacks.forEach((st, i) => {
    const key = `${st.group}/${st.label}`;
    // a stack measured before this screen opened has no time: only a change seen here is timed
    if (states[i] !== "measured") seen.current.set(key, -1);
    else if (seen.current.get(key) === -1 && started !== null) seen.current.set(key, Math.max(0, now - started));
  });
  return stacks.map((st) => {
    const t = seen.current.get(`${st.group}/${st.label}`);
    return t === undefined || t < 0 ? null : t;
  });
}

/** Seconds into the run as "0:14", "12:05". */
const clockText = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;

interface StackTableProps {
  stacks: PlannedStack[];
  states: StackState[];
  /** When the run started and the time now (seconds), to time the stacks seen finishing. */
  started: number | null;
  now: number;
  channel: number;
  perStack: number | null;
}

/** Fixed columns, so nothing moves as times appear. */
function StackTable({ stacks, states, started, now, channel, perStack }: StackTableProps) {
  const doneAt = useDoneAt(stacks, states, started, now);
  return (
    <table className={s.table} aria-label="Stacks">
      <colgroup>
        <col className={s.colStack} />
        <col className={s.colCondition} />
        <col />
        <col className={s.colTime} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Stack</th>
          <th scope="col">Condition</th>
          <th scope="col">State</th>
          <th scope="col" className={s.num} title="How far into the run each stack was measured">
            Time
          </th>
        </tr>
      </thead>
      <tbody>
        {stacks.map((st, i) => (
          <tr key={`${st.group}/${st.label}`} className={clsx(states[i] === "measuring" && s.active)}>
            <td>
              <span className={s.stack}>
                <Thumb path={st.path} channel={channel} size={24} />
                <span className={s.name}>{st.name}</span>
              </span>
            </td>
            <td>
              <span className={s.cond}>
                <span className={s.dot} style={{ background: seriesVar(st.color) }} aria-hidden="true" />
                {st.group}
              </span>
            </td>
            <td>
              <StateCell state={states[i]!} />
            </td>
            <td className={s.num}>{timeText(states[i]!, doneAt[i] ?? null, perStack)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The Time cell: when a measured stack finished, about how long the one being measured takes. */
function timeText(state: StackState, doneAt: number | null, perStack: number | null): string {
  if (state === "measured" && doneAt !== null) return clockText(doneAt);
  if (state === "measuring" && perStack !== null) return `about ${Math.max(5, Math.round(perStack / 5) * 5)}\u202fs`;
  return "";
}

function StateCell({ state }: { state: StackState }) {
  return (
    <span className={clsx(s.state, s[state])}>
      {state === "measured" && <Check size={14} strokeWidth={2} className={s.ok} aria-hidden="true" />}
      {STATE_TEXT[state]}
      {state === "measuring" && <ProgressLine fraction={null} className={s.rowBar} />}
    </span>
  );
}
