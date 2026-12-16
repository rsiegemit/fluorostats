import { useState } from "react";
import { Field, ProgressLine, Select, Slider } from "@/components";
import { progress, remainingText } from "@/features/jobs/jobModel";
import { useJobs } from "@/api/hooks";
import { useNow } from "@/features/jobs/useNow";
import { useRunLabel } from "@/features/jobs/runLabel";
import { useCopy } from "@/lib/useCopy";
import type { Pair } from "./compare";
import { Facts } from "./ComparePanel";
import { PairPicker } from "./PairPicker";
import { PlanCurve } from "./PlanCurve";
import { floorText, PLAN_N_BOOT, PLAN_TARGET, PLAN_UP_TO, pilotCaveat, planCorrections, planFacts, planFailure, planNames, planVerdict, type PlanCorrection } from "./plan";
import { listedAs } from "./conditionNames";
import { familyColumns, usePowerPlan, type PlanState } from "./usePowerPlan";
import { planSizes } from "./plan";
import { samplesText } from "./words";
import { COPY_SENTENCE, TOOLS } from "@/lib/tools";
import s from "./Board.module.css";
import { WidePanel, type PanelContext } from "./WidePanel";

const CURVE_HEIGHT = 330;

/** The corrections on offer for this board, the run's own first, and the one chosen. */
function useCorrection(ctx: PanelContext): [PlanCorrection[], PlanCorrection, (id: string) => void] {
  const { board, metric } = ctx;
  const options = planCorrections(board.familyOf(metric.column), familyColumns(board, metric.column).length);
  const [id, setId] = useState<string>(options[0]!.id);
  return [options, options.find((o) => o.id === id) ?? options[0]!, setId];
}

/** Plan sample size, opened in place: the power curve on the left, the answer and its settings on the right. */
export function PlanPanel({ ctx }: { ctx: PanelContext }) {
  const { board, metric, groups } = ctx;
  const names = planNames(groups);
  // the words name the conditions as the results list does (r14 desktop L3); the pickers keep them whole
  const listed = listedAs(groups);
  // the pair Compare was last on (or its default), so the plan is for the pair just compared
  const pair = board.pairOf(metric.column);
  const setPair = (p: Pair | null) => board.setPair(metric.column, p);
  const [target, setTarget] = useState(PLAN_TARGET);
  const [upTo, setUpTo] = useState<number>(PLAN_UP_TO[0]);
  const [options, correction, choose] = useCorrection(ctx);
  const plan = usePowerPlan(board, metric, pair, correction, upTo);
  const { copy, label } = useCopy();
  const a = groups.find((g) => g.name === pair?.a);
  const b = groups.find((g) => g.name === pair?.b);
  // the pair in full, on hover, where its words leave out the start the conditions share
  const whole = pair && (listed.as(pair.a) !== pair.a || listed.as(pair.b) !== pair.b) ? `${pair.a} against ${pair.b}` : undefined;
  const said = plan.status === "ready" ? planVerdict(plan.points, target) : null;
  const facts = plan.status === "ready" && a && b ? planFacts(plan.points, target, a.n, b.n, correction.alpha) : [];
  const sentence = [said, ...facts.map((f) => `${f.value}: ${f.label}.`), `A clear result here means ${correction.meaning}.`].filter(Boolean).join(" ");

  const left = (
    <>
      <p className={s.finding} title={whole}>
        {/* one line; what "clear" means under the correction is said beside its setting (r12 aes N4) */}
        Chance of a clear result, by samples per condition, for {pair ? listed.as(pair.a) : "one condition"} against {pair ? listed.as(pair.b) : "another"}.
      </p>
      <PlanLeft plan={plan} target={target} upTo={upTo} />
      <p className={`${s.caption} ${s.whole}`}>Simulated by resampling the samples you have, {PLAN_N_BOOT} experiments per size.</p>
    </>
  );
  return (
    <WidePanel ctx={ctx} tool={TOOLS.plan.name} left={left} onCopy={() => void copy(sentence)} copyState={label(COPY_SENTENCE)}>
      {pair && <PairPicker lead="Plan for" join="against" names={names} pair={pair} onChange={setPair} />}
      {/* while it simulates, the waiting line beside the curve says so once: no second "Simulating…" here */}
      {(said || plan.status === "failed") && <p className={s.finding}>{said ?? (plan.status === "failed" ? planFailure(plan.message, metric) : "")}</p>}
      <Facts facts={facts} />
      {plan.status === "ready" && floorText(plan.points, correction.alpha) && <p className={s.note}>{floorText(plan.points, correction.alpha)}</p>}
      <div className={s.settings}>
        <Slider label="Chance of a clear result" heading="Chance of a clear result" value={Math.round(target * 100)} onChange={(v) => setTarget(v / 100)} min={50} max={99} integer unit="%" />
        <Field label="Correcting for" help={`A clear result here means ${correction.meaning}.`}>
          <Select quiet value={correction.id} onChange={(e) => choose(e.target.value)} aria-label="Correcting for">
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <UpToField value={upTo} onChange={setUpTo} />
      </div>
      {a && b && (
        <p className={s.note} title={whole}>
          The estimate resamples {samplesText(a.n)} of {listed.as(a.name)} and {b.n} of {listed.as(b.name)}, so it is only as good as they are typical: a real difference smaller than the one measured needs more.
          {pilotCaveat([a.n, b.n]) && ` ${pilotCaveat([a.n, b.n])}`}
        </p>
      )}
    </WidePanel>
  );
}

/** The curve when the simulation has finished; until then one line on its progress (why it failed is the verdict). */
/** How many samples per condition the simulation reaches: a noisy measure may need more than the first 12. */
function UpToField({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <Field label="Simulate up to" help="The most samples per condition simulated; more take longer.">
      <Select quiet value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Simulate up to">
        {PLAN_UP_TO.map((n) => (
          <option key={n} value={n}>
            {n} per condition
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function PlanLeft({ plan, target, upTo = PLAN_UP_TO[0] }: { plan: PlanState; target: number; upTo?: number }) {
  if (plan.status === "ready") return <PlanCurve points={plan.points} target={target} height={CURVE_HEIGHT} />;
  if (plan.status === "failed") return null;
  const p = plan.job ? progress(plan.job) : null;
  const queued = plan.job?.status === "queued";
  return (
    <div className={s.waiting} role="status">
      <span>{queued ? <Waiting /> : `Simulating experiments of ${Math.min(...planSizes(upTo))} to ${Math.max(...planSizes(upTo))} samples per condition…`}</span>
      <ProgressLine fraction={queued ? null : (p?.fraction ?? null)} />
    </div>
  );
}

/** While the simulation waits its turn: the run it waits for, by name, and how long that has left (r13 walk-2 M2). */
function Waiting() {
  const running = (useJobs().data ?? []).find((j) => j.status === "running");
  const runLabel = useRunLabel();
  const now = useNow();
  if (!running) return <>Waiting for the run going now to finish…</>;
  const left = remainingText(running, now);
  return (
    <>
      Waiting for “{runLabel(running).title}” to finish{left ? ` (${left})` : ""}; the simulation starts then.
    </>
  );
}
