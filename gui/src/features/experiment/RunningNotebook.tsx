import { Button, ProgressLine, Stat } from "@/components";
import { isActive } from "@/features/jobs/jobModel";
import { useCancelJob } from "@/features/jobs/useCancelJob";
import { leftReadout } from "./runProgress";
import type { RunningJob } from "./useRunningJob";
import s from "./RunPanel.module.css";

const clock = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "Not yet";

/** The notebook while a run goes: how far it is, its settings, and Stop. */
export function RunningNotebook({ run, analysisTitle }: { run: RunningJob; analysisTitle: string }) {
  const { job, plan, progress: p, left } = run;
  const { cancelling, cancelError, cancel } = useCancelJob();
  const active = !!job && isActive(job.status);
  const total = p.total ?? plan?.stacks.length ?? null;
  const time = leftReadout(left);
  return (
    <div className={s.panel}>
      <div className={s.scroll}>
        <section className={s.head} aria-label="Progress">
          <h2 className={s.title}>{analysisTitle}</h2>
          <div className={s.readout}>
            <div>
              <span className={s.number}>
                {p.done}
                {total !== null && <span className={s.unit}>of {total}</span>}
              </span>
              <span className={s.label}>stacks measured</span>
            </div>
            {active && (
              <div>
                <span className={s.number}>
                  {time ? time.value : "—"}
                  {time && <span className={s.unit}>{time.unit}</span>}
                </span>
                <span className={s.label} title={time ? "Estimated from the stacks measured so far" : "Estimated once the first stack is measured"}>
                  left
                </span>
              </div>
            )}
          </div>
          <ProgressLine fraction={p.fraction} active={active} label="Stacks measured" className={s.bar} />
        </section>
        <section className={s.section} aria-labelledby="run-settings">
          <h3 id="run-settings" className={s.h}>
            This run
          </h3>
          {plan?.settings.map((row) => <Stat key={row.label} label={row.label} value={row.value} />)}
          {plan?.control && <Stat label="Control" value={plan.control} />}
          <Stat label="Started" value={clock(job?.started)} />
        </section>
      </div>
      {active && job && (
        <footer className={s.foot}>
          <div className={s.scope}>
            <span>{plan?.figures ? "Stopping writes no tables; figures drawn so far stay." : "Stopping writes no tables."}</span>
            {cancelError && <span role="alert">{cancelError}</span>}
          </div>
          <Button loading={!!cancelling[job.id]} onClick={() => void cancel(job)}>
            Stop the run
          </Button>
        </footer>
      )}
    </div>
  );
}
