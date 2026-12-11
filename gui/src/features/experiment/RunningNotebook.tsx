import { StopRun } from "@/features/jobs/StopRun";
import { useEffect, useRef } from "react";
import { announce, ProgressLine, Stat } from "@/components";
import { fmtRemaining } from "@/lib/eta";
import { landOnView } from "@/lib/focusRescue";
import { isActive } from "@/features/jobs/jobModel";
import { useCancelJob } from "@/features/jobs/useCancelJob";
import { leftReadout, partialRun } from "./runProgress";
import type { RunningJob } from "./useRunningJob";
import s from "./RunPanel.module.css";

const clock = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "Not yet";

/** Progress is spoken every few stacks, or after a quiet while, never on every stack. */
const ANNOUNCE_EVERY_STACKS = 5;
const ANNOUNCE_EVERY_S = 15;

/** Says "7 of 15 stacks measured, about 25 s left" to screen readers, throttled. */
function useProgressAnnouncements(done: number, total: number | null, left: number | null, now: number, active: boolean) {
  const said = useRef({ done: 0, at: now });
  useEffect(() => {
    if (!active || done === said.current.done) return;
    if (done - said.current.done < ANNOUNCE_EVERY_STACKS && now - said.current.at < ANNOUNCE_EVERY_S) return;
    said.current = { done, at: now };
    announce(`${done}${total !== null ? ` of ${total}` : ""} stacks measured${left !== null ? `, ${fmtRemaining(left)}` : ""}.`);
  }, [done, total, left, now, active]);
}

/** The notebook while a run goes: how far it is, its settings, and Stop. */
export function RunningNotebook({ run, analysisTitle }: { run: RunningJob; analysisTitle: string }) {
  const { job, plan, progress: p, left } = run;
  const { cancelling, cancelError, cancel } = useCancelJob();
  const active = !!job && isActive(job.status);
  // a run that could not measure some files counts only those it measured, never the ones it tried
  const partial = job ? partialRun(job) : null;
  const total = partial ? partial.of : (p.total ?? plan?.stacks.length ?? null);
  const measured = partial ? partial.of - partial.failed : p.done;
  const time = leftReadout(left);
  // before the first stack is done the stacks are all under way at once: say it is starting, and keep the line moving
  const starting = active && p.done === 0;
  useProgressAnnouncements(p.done, total, left, run.now, active);
  return (
    <div className={s.panel}>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="This run">
        <section className={s.head} aria-label="Progress">
          <h2 className={s.title}>{analysisTitle}</h2>
          <div className={s.readout}>
            <div>
              <span className={s.number}>
                {measured}
                {total !== null && <span className={s.unit}>of {total}</span>}
              </span>
              <span className={s.label}>stacks measured</span>
            </div>
            {active && (
              <div>
                <span className={s.number}>
                  {time ? time.value : <span className={s.unit}>{starting ? "Starting" : "—"}</span>}
                  {time && <span className={s.unit}>{time.unit}</span>}
                </span>
                {/* "left" only under a time: never dangling under "Starting" */}
                <span className={s.label} title={time ? "Estimated from the stacks measured so far, or from earlier runs on this computer" : "Estimated once two stacks are measured, or from an earlier run of this analysis here"}>
                  {time ? "left" : "time left"}
                </span>
              </div>
            )}
          </div>
          <ProgressLine fraction={starting ? null : p.fraction} active={active} label="Stacks measured" className={s.bar} />
        </section>
        <section className={s.section} aria-labelledby="run-settings">
          <h3 id="run-settings" className={s.h}>
            This run
          </h3>
          {plan?.settings.map((row) => <Stat key={row.label} label={row.label} value={row.value} />)}
          {plan?.control && <Stat label="Control condition" value={plan.control} />}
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
