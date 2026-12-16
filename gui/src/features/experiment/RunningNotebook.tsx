import { StopRun } from "@/features/jobs/StopRun";
import { useEffect, useRef } from "react";
import { announce, ProgressLine, Stat } from "@/components";
import { fmtRemaining, OVERDUE_TEXT } from "@/lib/eta";
import { landOnView } from "@/lib/focusRescue";
import { isActive } from "@/features/jobs/jobModel";
import { useCancelJob } from "@/features/jobs/useCancelJob";
import { leftReadout, partialRun, refusal } from "./runProgress";
import { countSentence, speakNow } from "@/lib/progressSpeech";
import { fmtClock } from "@/lib/dates";
import { upperFirst } from "@/lib/format";
import type { RunningJob } from "./useRunningJob";
import s from "./RunPanel.module.css";

const clock = (seconds: number | null | undefined) =>
  seconds ? fmtClock(new Date(seconds * 1000)) : "Not yet";

/** Says "7 of 15 stacks measured, about 25 s left" to screen readers: the count the readout shows, at most every few seconds (`speakNow`). */
function useProgressAnnouncements(done: number, total: number | null, noun: string, left: number | null, now: number, active: boolean) {
  const said = useRef({ done: 0, at: now });
  useEffect(() => {
    if (!active || !speakNow(said.current, done, now)) return;
    said.current = { done, at: now };
    announce(`${countSentence(done, total, noun)}${left !== null ? `, ${fmtRemaining(left)}` : ""}.`);
  }, [done, total, noun, left, now, active]);
}

/** The two big numbers: stacks measured, read as the sentence the live region says ("8 of 29 stacks measured"), and the time left; "Starting…" alone before there is a time, "Longer than estimated" while the run is slower than said. */
function Readout({ measured, total, noun, time, starting, overdue = false }: { measured: number; total: number | null; noun: string; time: { value: string; unit: string } | null; starting: boolean; overdue?: boolean }) {
  return (
    <div className={s.readout}>
      <div role="group" aria-label={countSentence(measured, total, noun)}>
        <span className={s.number} aria-hidden="true">
          {measured}
          {total !== null && <span className={s.unit}>of {total}</span>}
        </span>
        <span className={s.label} aria-hidden="true">
          {noun}s measured
        </span>
      </div>
      {time ? (
        <div>
          <span className={s.number}>
            {time.value} <span className={s.unit}>{time.unit}</span>
          </span>
          <span className={s.label} title="Estimated from the stacks measured so far, or from earlier runs on this computer">
            left
          </span>
        </div>
      ) : (
        (starting || overdue) && (
          <div>
            <span className={s.number}>
              <span className={s.unit}>{starting ? "Starting…" : `${OVERDUE_TEXT.charAt(0).toUpperCase()}${OVERDUE_TEXT.slice(1)}`}</span>
            </span>
          </div>
        )
      )}
    </div>
  );
}

/** The notebook while a run goes: how far it is, its settings, and Stop. */
export function RunningNotebook({ run, analysisTitle }: { run: RunningJob; analysisTitle: string }) {
  const { job, plan, noun, progress: p, left } = run;
  const { cancelling, cancelError, cancel } = useCancelJob();
  const active = !!job && isActive(job.status);
  // a run that could not measure some files counts only those it measured, never the ones it tried
  const partial = job ? partialRun(job) : null;
  const total = partial ? partial.of : (p.total ?? plan?.stacks.length ?? null);
  // a run refused before any stack was measured counts none, though it named them all
  const measured = partial ? partial.of - partial.failed : job && refusal(job.error) ? 0 : p.done;
  const time = leftReadout(left);
  // before the first stack is done the stacks are all under way at once: say it is starting, and keep the line moving
  const starting = active && p.done === 0;
  useProgressAnnouncements(measured, total, noun, left, run.now, active);
  return (
    <div className={s.panel}>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="This run">
        <section className={s.head} aria-label="Progress">
          <h2 className={s.title}>{analysisTitle}</h2>
          <Readout measured={measured} total={total} noun={noun} time={active ? time : null} starting={starting} overdue={active && left !== null && left < 0} />
          {/* only a run under way waits on an unknown total: a finished one's bar is full, or empty, never a still segment */}
          <ProgressLine fraction={starting ? null : (p.fraction ?? (active ? null : job?.status === "succeeded" ? 1 : 0))} active={active} label={`${upperFirst(noun)}s measured`} className={s.bar} />
        </section>
        <section className={s.section} aria-labelledby="run-settings">
          <h3 id="run-settings" className={s.h}>
            This run
          </h3>
          {/* each setting's name over its value: a long value ("Objects by watershed, …") never squeezes its name to three lines */}
          <dl className={s.settings}>
            {[...(plan?.settings ?? []), ...(plan?.control ? [{ label: "Control condition", value: plan.control }] : [])].map((row) => (
              <div key={row.label} className={s.setting}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          <Stat label="Started" value={clock(job?.started)} />
        </section>
      </div>
      {active && job && (
        <footer className={s.foot}>
          <div className={s.scope}>
            <span>{plan?.figures ? "Stopping writes no tables; figures drawn so far stay." : "Stopping writes no tables."}</span>
            {cancelError && <span role="alert">{cancelError}</span>}
          </div>
          <StopRun loading={!!cancelling[job.id]} onStop={() => void cancel(job).then(() => landOnView(true))} />
        </footer>
      )}
    </div>
  );
}
