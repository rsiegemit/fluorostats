import clsx from "clsx";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { sampleName, sampleValue, valueText } from "./words";
import { oneSampleRows } from "./oneSample";
import { panelId } from "./WidePanel";
import s from "./Board.module.css";

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** A measure's values as CSV, one row per sample, exactly as the run wrote them. */
export function samplesCsv(metric: MetricSpec, groups: readonly StripGroup[]): string {
  const rows = groups.flatMap((g) => g.points.map((p) => [g.name, p.label, p.aux ? "extra field" : "sample", String(p.value)]));
  return [["condition", "sample", "role", metric.column], ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/**
 * A run of one sample per condition: nothing can be tested, so its values are the result, as a results sheet lists a
 * one-sample column (Prism): one row per measure, one column per condition, its sample named above its values. With one
 * condition this is the whole board; with more, each card below still draws its measure across them (design r3 R3-5).
 */
export function OneSampleTable({ metrics, groupsOf, anchors = false }: { metrics: readonly MetricSpec[]; groupsOf: (column: string) => StripGroup[]; anchors?: boolean }) {
  const columns = oneSampleRows(metrics, groupsOf);
  const one = columns.length === 1;
  const title = one ? "The sample’s values" : "Each condition’s sample";
  return (
    <section className={s.oneSample} aria-labelledby="one-sample-title">
      <h2 id="one-sample-title" className={s.oneSampleHead}>
        {title}
      </h2>
      <p className={s.oneSampleLede}>{one ? "One sample, so nothing can be tested or charted: these are its values as measured." : "Every condition has one sample, so no difference can be tested: these are the values as measured."}</p>
      <div className={s.samples} tabIndex={0} role="region" aria-label={`${title}, every measure`}>
        <table className={clsx(s.table, s.oneSampleTable)}>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              {columns.map((c) => (
                <th key={c.condition} scope="col" className={s.num}>
                  {c.condition}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className={s.muted}>
                Sample
              </th>
              {/* whole: with one sample a condition, a name cut to what tells it apart ("(1)") says nothing */}
              {columns.map((c) => (
                <td key={c.condition} className={clsx(s.num, s.muted)}>
                  {c.sample}
                </td>
              ))}
            </tr>
            {metrics.map((m, i) => (
              // with no card below, each row is where the results list takes a measure (`anchors`)
              <tr key={m.column} id={anchors ? panelId(m.column) : undefined}>
                <th scope="row" title={m.help || undefined}>
                  {m.label}
                </th>
                {/* a count as the whole number it is ("3", never "3.00": paper supp 3) */}
                {columns.map((c) => (
                  <td key={c.condition} className={s.num}>
                    {c.values[i] === null ? valueText(null, m) : sampleValue(c.values[i]!, m)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Every sample of a measure, by condition: the numbers behind the dots. */
export function SamplesTable({ metric, groups }: { metric: MetricSpec; groups: StripGroup[] }) {
  return (
    // it scrolls on its own: a stop for the keyboard, named for readers
    <div className={s.samples} tabIndex={0} role="region" aria-label={`${metric.label}, every sample`}>
      <table className={s.table}>
        <caption className="visually-hidden">{metric.label}, every sample</caption>
        <thead>
          <tr>
            <th scope="col">Sample</th>
            <th scope="col">Condition</th>
            <th scope="col" className={s.num}>
              {metric.label}
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((g) =>
            g.points.map((p, i) => (
              <tr key={`${g.name}-${i}`}>
                <th scope="row" title={p.label}>
                  {sampleName(p.label, g.name)}
                  {p.aux && <span className={s.muted}>, extra field</span>}
                </th>
                <td>{g.name}</td>
                <td className={s.num}>{valueText(p.value, metric)}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}
