import { useRef } from "react";
import type { Job } from "@/api/types";
import clsx from "clsx";
import { Check } from "lucide-react";
import { ICON_STRONG } from "@/components/icon";
import { Button, Disclosure, Notice, ProgressLine } from "@/components";
import { seriesVar } from "@/lib/color";
import { failureAdvice } from "@/features/jobs/jobModel";
import { announced, failedReasons, partialRun, readableLog, refusal, runTitle, stackFailures, stackStates, type PartialRun, type StackState, whyFailed } from "./runProgress";
import { useCopy } from "@/lib/useCopy";
import type { PlannedStack } from "./runPlan";
import { Thumb } from "./Thumb";
import { failureWords, runErrorWords } from "./runErrors";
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
  const states = stackStates(stacks, log, job.status, job.error);
  const partial = partialRun(job);
  return (
    <section className={ws.sheet} aria-label="Stacks in this run">
      <div className={ws.scroller}>
        <header className={ws.head}>
          <div className={ws.titleBlock}>
            <h1 className={ws.title}>{runTitle(job, stacks.length, plan?.noun)}</h1>
            <p className={ws.sub}>{partial ? partialSentence(partial) : sentenceOf(job.status, job.error)}</p>
          </div>
          <div className={ws.headActions}>
            {(job.status === "succeeded" || partial) && (
              <Button variant="primary" onClick={onResults}>
                Open the results
              </Button>
            )}
            {(job.status === "failed" || job.status === "cancelled" || job.status === "interrupted") && <Button onClick={onBack}>Back to the conditions</Button>}
          </div>
        </header>
        <FailureNotes job={job} partial={partial} />
        {/* a run not set up here (run again from its results) has no plan: the stacks its log has named so far */}
        {stacks.length === 0 && <LoggedStacks log={log} error={job.error} active={job.status === "running" || job.status === "queued"} total={run.progress.total} />}
        {stacks.length > 0 && (
          <StackTable
            stacks={stacks}
            states={states}
            whys={stackFailures(stacks, job.error)}
            started={job.started}
            now={run.now}
            perStack={run.progress.done ? (run.now - (job.started ?? run.now)) / run.progress.done : null}
          />
        )}
        <RunLog log={log} />
      </div>
    </section>
  );
}

/** Each stack the log has named, with its condition (measured, unless the run's error says it could not be), and the next under way
    while the run goes: none once every stack of the run (`total`, where it is known) is named, the run then writing its tables. */
function LoggedStacks({ log, error, active, total }: { log: string; error: string | null; active: boolean; total: number | null }) {
  const seen = announced(log);
  const next = active && (total === null || seen.length < total);
  const failed = failedReasons(error);
  const refused = refusal(error);
  if (!seen.length && !active) return null;
  return (
    <table className={s.table} aria-label="Stacks">
      <colgroup>
        <col className={s.colStack} />
        <col className={s.colCondition} />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Stack</th>
          <th scope="col">Condition</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {seen.map((st, i) => (
          <tr key={`${i}-${st.tag}/${st.label}`}>
            <td>
              <span className={s.name}>{st.label}</span>
            </td>
            <td>{st.tag.split("/")[0]}</td>
            <td>
              {/* a refused run: each stack's own cause where the error lists it, else none: its one cause is said above, once */}
              <LoggedState why={whyFailed(failed, st.tag.split("/")[0]!, [st.label]) ?? (refused === null ? undefined : "")} />
            </td>
          </tr>
        ))}
        {next && (
          <tr className={s.active}>
            <td colSpan={2}>{seen.length ? "The next stack" : "The first stack"}</td>
            <td>
              <StateCell state="measuring" />
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function LoggedState({ why }: { why: string | undefined }) {
  return why === undefined ? <StateCell state="measured" /> : <StateCell state="failed" why={why} />;
}

/** The log, folded away: readable lines, and the raw log one click from the clipboard. */
function RunLog({ log }: { log: string }) {
  const { copy, label } = useCopy();
  return (
    <Disclosure summary="Show log" openSummary="Hide log" className={s.log}>
      <pre className={s.logText} aria-label="Log">
        {log ? readableLog(log) : "Nothing written yet."}
      </pre>
      {log && (
        <Button variant="quiet" size="sm" onClick={() => void copy(log)}>
          {label("Copy raw log")}
        </Button>
      )}
    </Disclosure>
  );
}

/** Under a failed run's title: each file it could not measure and why, when it wrote the rest; else what to do. */
function FailureNotes({ job, partial }: { job: Job; partial: PartialRun | null }) {
  if (partial) {
    const them = partial.failed === 1 ? "it" : "them";
    return (
      <div className={ws.notes}>
        <Notice tone="warn" title={`${partial.failed === 1 ? "This file" : "These files"} could not be measured`}>
          <ul className={ws.failedFiles}>
            {partial.files.map((f) => (
              <li key={f}>{failureWords(f)}</li>
            ))}
          </ul>
          Fix or remove {them} and run again to include {them}.
        </Notice>
      </div>
    );
  }
  if (job.status !== "failed") return null;
  return (
    <div className={ws.notes}>
      <Notice tone="error">{failureAdvice(job)}</Notice>
    </div>
  );
}

/** A run that measured all but some files: what it wrote, and what it left out. */
const partialSentence = (p: PartialRun) =>
  `${p.failed} ${p.failed === 1 ? "file" : "files"} could not be measured; the tables and tests are of the other ${p.of - p.failed}.`;

function sentenceOf(status: string, error: string | null): string {
  if (status === "running" || status === "queued") return "You can go back to Explore while this runs; Results opens when it finishes.";
  if (status === "succeeded") return "Every stack was measured and the tables are written.";
  // the command line's refusal in the app's words: files by name, never an option or a whole path
  if (status === "failed") return error ? `It stopped: ${runErrorWords(error)}` : "It stopped before every stack was measured.";
  return "It was stopped before every stack was measured, so no tables were written.";
}

const STATE_TEXT: Record<StackState, string> = {
  measured: "Measured",
  measuring: "Measuring",
  waiting: "Waiting",
  failed: "Could not be measured",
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
  /** Why each stack could not be measured, for those that could not. */
  whys: (string | undefined)[];
  /** When the run started and the time now (seconds), to time the stacks seen finishing. */
  started: number | null;
  now: number;
  perStack: number | null;
}

/** Fixed columns, so nothing moves as times appear. */
function StackTable({ stacks, states, whys, started, now, perStack }: StackTableProps) {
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
                <Thumb path={st.path} size="row" />
                <span className={s.name}>{st.name}</span>
              </span>
            </td>
            <td>
              <span className={s.cond}>
                <span className={s.dot} style={{ background: st.hex || seriesVar(st.color) }} aria-hidden="true" />
                {st.group}
              </span>
            </td>
            <td>
              <StateCell state={states[i]!} why={whys[i]} />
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

function StateCell({ state, why }: { state: StackState; why?: string }) {
  return (
    <span className={clsx(s.state, s[state], why && s.stateWhy)}>
      {state === "measured" && <Check {...ICON_STRONG} className={s.ok} aria-hidden="true" />}
      {STATE_TEXT[state]}
      {why && <span className={s.why}>{runErrorWords(why)}</span>}
      {state === "measuring" && <ProgressLine fraction={null} className={s.rowBar} />}
    </span>
  );
}
