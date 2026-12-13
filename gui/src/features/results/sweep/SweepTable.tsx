import type { Sweep } from "@/api/types";
import type { metricInfo } from "@/lib/metrics";
import { ellipsis } from "../board/labelLayout";
import { sigText, valueText, withUnitText } from "../board/words";
import { fmtSig, spreadDecimals } from "@/lib/format";
import { conditionsWithValue, nameOf, partialTrend, pText, rhoText } from "./sweepModel";
import s from "./Sweep.module.css";

/** A condition's name in a column head, cut in its middle past this many characters (its whole name on hover). */
const HEAD_CHARS = 24;

type Info = ReturnType<typeof metricInfo>;

/** Whether a measure's means rest on different numbers of samples (a value or a condition with fewer): the cells that differ then say their n. */
export const nVaries = (sweep: Sweep, measure: string) => new Set(sweep.means.filter((m) => m.measure === measure && m.mean !== null).map((m) => m.n)).size > 1;

/** The number of samples most of a measure's means rest on: a cell says its n only where it differs from it. */
export function usualN(sweep: Sweep, measure: string): number | null {
  const counts = new Map<number, number>();
  for (const m of sweep.means) if (m.measure === measure && m.mean !== null) counts.set(m.n, (counts.get(m.n) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}

/** A number of a measure at one value of the sweep (a mean, or `unit` false its SEM) at the decimals of that value's SEMs of
    the measure (`spreadDecimals`), as that run's board and tables write it ("6.4 %", never "6.38 %": r14 walk-3 R14-6). */
export function sweepNumber(sweep: Sweep, measure: string, value: number, v: number, info: Info, unit = true): string {
  const k = info.format === "percent" ? 100 : 1;
  const d = spreadDecimals(sweep.means.filter((m) => m.measure === measure && m.value === value).map((m) => (m.sem === null ? null : m.sem * k)));
  if (d === undefined) return unit ? valueText(v, info) : sigText(v * k);
  const n = fmtSig(v * k, d, false);
  return unit ? withUnitText(n, info) : n;
}

/** A value's trend in the table: ρ and its q, or why there is none to read ("— (2 of 4 conditions)", as the trend test says). */
export function trendCell(sweep: Sweep, measure: string, value: number, t: Sweep["trends"][number] | undefined): string {
  const censored = sweep.means.filter((m) => m.measure === measure && m.value === value).reduce((n, m) => n + (m.censored ?? 0), 0);
  if (censored) return `— (${censored} beyond the depths sampled)`;
  if (partialTrend(sweep, measure, value)) return `— (${conditionsWithValue(sweep, measure, value).length} of ${sweep.conditions.length} conditions)`;
  // a full-depth window over stacks of different depths: not tested, as the run's own tests say (r13 walk-1 M-d)
  if (t?.reason) return `— (not tested: ${t.reason})`;
  if (!t || t.rho === null) return "—";
  // a measure the run did not test has its ρ read, with no p claimed for it
  if (t.p == null && t.q == null) return `${rhoText(t.rho)}, not tested in the run`;
  return `${rhoText(t.rho)}, ${pText(t.q ?? t.p).replace(/^p/, t.q == null ? "p" : "q")}`;
}

/** How the trend's p was found at this measure's values ("exact", "t approximation"), said in the caption. */
const trendMethods = (sweep: Sweep, measure: string) => [...new Set(sweep.trends.filter((t) => t.measure === measure && t.method).map((t) => t.method!))];

function caption(sweep: Sweep, measure: string, ordered: boolean, varies: boolean): string {
  const n = varies ? ", with its number of samples where they differ" : "";
  if (!ordered || sweep.untested) return `Mean per condition${n}`;
  const methods = trendMethods(sweep, measure);
  const how = methods.length ? `, p ${methods.join(" or ")}` : "";
  return `Mean per condition${n}; Spearman’s ρ along the conditions’ order, this sweep’s own test, not one of the board’s (q corrected over the run’s measures${how})`;
}

/** Each value's mean per condition and, for an ordered series, its trend: the numbers the chart draws. */
export function SweepTable({ sweep, measure, values, info, ordered }: { sweep: Sweep; measure: string; values: number[]; info: Info; ordered: boolean }) {
  const varies = nVaries(sweep, measure);
  const usual = usualN(sweep, measure);
  // a condition whose n is the same at every value says it once, in its head, never on each row; when n differs anywhere
  // every such head says it, the usual n too, never some conditions' n and not others' (r13 paper N19)
  const ownN = (c: string) => {
    const ns = new Set(sweep.means.filter((x) => x.measure === measure && x.condition === c && x.mean !== null).map((x) => x.n));
    const [n] = [...ns];
    return varies && ns.size === 1 ? n! : null;
  };
  const cell = (value: number, c: string) => {
    const mn = sweep.means.find((x) => x.measure === measure && x.value === value && x.condition === c);
    const beyond = mn?.censored ? `${mn.censored} beyond the depths sampled` : "";
    if (!mn || mn.mean === null) return beyond || "—";
    const shown = `${sweepNumber(sweep, measure, value, mn.mean, info)}${varies && mn.n !== usual && ownN(c) === null ? ` (n = ${mn.n})` : ""}`;
    return beyond ? `${shown} (+ ${beyond})` : shown;
  };
  const trend = (value: number) => sweep.trends.find((t) => t.measure === measure && t.value === value);
  const withTrend = ordered && !sweep.untested;
  return (
    <table className={s.table}>
      <caption className={s.caption}>{caption(sweep, measure, ordered, varies)}</caption>
      <thead>
        <tr>
          <th scope="col">{sweep.label}</th>
          {sweep.conditions.map((c) => (
            <th key={c} scope="col" className={s.r} title={c}>
              {ellipsis(c, HEAD_CHARS)}
              {ownN(c) !== null && `, n = ${ownN(c)}`}
            </th>
          ))}
          {withTrend && (
            <th scope="col" className={s.r}>
              Trend ρ
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {values.map((value) => (
          <tr key={value}>
            <th scope="row">{nameOf(sweep, value)}</th>
            {sweep.conditions.map((c) => (
              <td key={c} className={s.r}>
                {cell(value, c)}
              </td>
            ))}
            {withTrend && <td className={s.r}>{trendCell(sweep, measure, value, trend(value))}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
