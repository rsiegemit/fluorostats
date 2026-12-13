import type { Sweep } from "@/api/types";
import { DotChart, type DotRow } from "../DotChart";
import { bestScore, nameOf, SCORE_DECIMALS, scoreMeasures, scoreText, scoringText } from "./sweepModel";
import s from "./Sweep.module.css";
import { CI_WORDS } from "@/lib/copy";
import { MISSING } from "@/lib/format";
import { SCORES } from "@/features/results/scoringModel";

/** A score's name as the score run's own summary says it. */
const scoreName = (m: string) => SCORES.find((x) => x.column === m)?.label ?? m;

/**
 * Each scored value's score as a dot with its bootstrap 95% interval, a row per score and value, the rows of one
 * score together (every value's F1, then every value's precision): values tried are compared, never joined by a line,
 * and drawn in the text colour, as a score is no condition.
 */
function scoreRows(sweep: Sweep, measures: readonly string[], values: readonly number[]): DotRow[] {
  return measures.flatMap((m) =>
    values.flatMap((value) => {
      const sc = sweep.scores?.find((x) => x.value === value && x.measure === m);
      if (!sc || sc.mean === null) return [];
      return [{ key: `${m}-${value}`, label: nameOf(sweep, value), sub: measures.length > 1 ? scoreName(m) : undefined, value: sc.mean, low: sc.ci_low, high: sc.ci_high, note: scoreText(sc) }];
    }),
  );
}

/** How well each run's segmentation scored against its ground truth: the best value per score once every value is scored, a chart and the numbers. */
export function ScoresSweep({ sweep, parentValue }: { sweep: Sweep; parentValue: number | null }) {
  const measures = scoreMeasures(sweep);
  const values = [...new Set((sweep.scores ?? []).map((sc) => sc.value))].sort((a, b) => a - b);
  const waiting = scoringText(sweep);
  const rows = scoreRows(sweep, measures, values);
  return (
    <section className={s.measure} aria-labelledby="sweep-scores" data-actions-shown="">
      <h3 id="sweep-scores" className={s.measureTitle}>
        Scored against the ground truth
      </h3>
      {waiting && <p className={s.note}>{waiting}</p>}
      <ul className={s.best}>
        {measures.map((m) => {
          const best = bestScore(sweep, m, parentValue);
          return best ? (
            <li key={m}>
              <strong>{scoreName(m)}</strong> {best}
            </li>
          ) : null;
        })}
      </ul>
      {rows.length > 0 && <DotChart rows={rows} axis={{ title: `Score (0 to 1), with its bootstrap ${CI_WORDS} interval`, format: "number", domain: [0, 1] }} ariaLabel={`Scores against the ground truth at each ${sweep.label}. ${rows.map((r) => `${r.label}${r.sub ? ` ${r.sub}` : ""}: ${r.note}`).join("; ")}`} />}
      <table className={s.table}>
        <caption className={s.caption}>Mean over all images, with its bootstrap {CI_WORDS} interval</caption>
        <thead>
          <tr>
            <th scope="col">{sweep.label}</th>
            {measures.map((m) => (
              <th key={m} scope="col" className={s.r}>
                {scoreName(m)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {values.map((value) => (
            <tr key={value}>
              <th scope="row">{nameOf(sweep, value)}</th>
              {measures.map((m) => {
                const sc = sweep.scores?.find((x) => x.value === value && x.measure === m);
                return (
                  <td key={m} className={s.r}>
                    {sc && sc.mean !== null ? `${sc.mean.toFixed(SCORE_DECIMALS)}${sc.ci_low !== null && sc.ci_high !== null ? ` (${sc.ci_low.toFixed(SCORE_DECIMALS)} to ${sc.ci_high.toFixed(SCORE_DECIMALS)})` : ""}` : MISSING}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
