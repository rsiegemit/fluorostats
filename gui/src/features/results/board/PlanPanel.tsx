import { useState } from "react";
import { Field, ProgressLine, Select, Slider } from "@/components";
import { progress } from "@/features/jobs/jobModel";
import { useCopy } from "@/lib/useCopy";
import { defaultPair, type Pair } from "./compare";
import { Facts } from "./ComparePanel";
import { PairPicker } from "./PairPicker";
import { PlanCurve } from "./PlanCurve";
import { clearMeaning, planFacts, planVerdict } from "./plan";
import { WidePanel, type PanelContext } from "./ResultPanel";
import { usePowerPlan, type PlanState } from "./usePowerPlan";
import { samplesText } from "./words";
import s from "./Board.module.css";

/** Plan sample size, opened in place: the power curve on the left, the answer and its settings on the right. */
export function PlanPanel({ ctx }: { ctx: PanelContext }) {
  const { board, metric, groups } = ctx;
  const names = groups.map((g) => g.name);
  const [pair, setPair] = useState<Pair | null>(() => defaultPair(board.testsOf(metric.column), names, board.control));
  const [target, setTarget] = useState(0.8);
  const [fdr, setFdr] = useState(false);
  const plan = usePowerPlan(board, metric, pair, fdr);
  const { copy, copied, failed } = useCopy();
  const a = groups.find((g) => g.name === pair?.a);
  const b = groups.find((g) => g.name === pair?.b);
  const said = plan.status === "ready" ? planVerdict(plan.points, target) : null;
  const facts = plan.status === "ready" && a && b ? planFacts(plan.points, target, a.n, b.n) : [];
  const sentence = [said, ...facts.map((f) => `${f.value}: ${f.label}.`), `A clear result here means ${clearMeaning(fdr)}.`].filter(Boolean).join(" ");

  const left = (
    <>
      <p className={s.finding}>
        Chance of a clear result ({clearMeaning(fdr)}) for {pair?.a ?? "one condition"} against {pair?.b ?? "another"}.
      </p>
      <PlanLeft plan={plan} target={target} />
      <p className={s.caption}>Simulated by resampling the samples you have, 1000 experiments per size.</p>
    </>
  );
  return (
    <WidePanel ctx={ctx} tool="Plan sample size" left={left} onCopy={() => void copy(sentence)} copyState={copied ? "Copied" : failed ? "Could not copy" : "Copy as a sentence"}>
      {pair && <PairPicker lead="Plan for" join="against" names={names} pair={pair} onChange={setPair} />}
      <p className={s.verdict}>{said ?? (plan.status === "failed" ? "The simulation could not run." : "Simulating experiments of each size…")}</p>
      <Facts facts={facts} />
      <div className={s.settings}>
        <Slider label="Chance of a clear result" heading="Chance of a clear result" value={Math.round(target * 100)} onChange={(v) => setTarget(v / 100)} min={50} max={99} integer unit="%" />
        <Field label="Correcting for">
          <Select quiet value={fdr ? "all" : "one"} onChange={(e) => setFdr(e.target.value === "all")} aria-label="Correcting for">
            <option value="one">A single test</option>
            <option value="all">Every measure, as in this run</option>
          </Select>
        </Field>
      </div>
      {a && b && (
        <p className={s.note}>
          The estimate resamples {samplesText(a.n)} of {a.name} and {b.n} of {b.name}, so it is only as good as they are typical: a real difference smaller than the one measured needs more.
        </p>
      )}
    </WidePanel>
  );
}

/** The curve when the simulation has finished; until then one line on its progress, or why it failed. */
function PlanLeft({ plan, target }: { plan: PlanState; target: number }) {
  if (plan.status === "ready") return <PlanCurve points={plan.points} target={target} height={330} />;
  if (plan.status === "failed") return <p className={s.waiting}>{plan.message}</p>;
  const p = plan.job ? progress(plan.job) : null;
  return (
    <div className={s.waiting} role="status">
      <span>Simulating experiments of 3 to 12 samples per condition…</span>
      <ProgressLine fraction={p?.fraction ?? null} />
    </div>
  );
}
