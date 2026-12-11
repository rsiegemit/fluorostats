import type { MetricSpec, StripGroup } from "../summaryModel";
import { sampleName, sampleValue, valueText } from "./words";
import { oneSampleRows } from "./oneSample";
import s from "./Board.module.css";

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** A measure's values as CSV, one row per sample, exactly as the run wrote them. */
export function samplesCsv(metric: MetricSpec, groups: readonly StripGroup[]): string {
  const rows = groups.flatMap((g) => g.points.map((p) => [g.name, p.label, p.aux ? "extra field" : "sample", String(p.value)]));
  return [["condition", "sample", "role", metric.column], ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/**
 * A run of one sample per condition: nothing can be tested, so its values lead, side by side, one row per sample and
 * one column per measure on the board (each card below still draws its measure).
 */
export function OneSampleTable({ metrics, groupsOf }: { metrics: readonly MetricSpec[]; groupsOf: (column: string) => StripGroup[] }) {
  const rows = oneSampleRows(metrics, groupsOf);
  return (
    <section className={s.oneSample} aria-labelledby="one-sample-title">
      <h2 id="one-sample-title" className={s.oneSampleHead}>
        Each condition’s sample
      </h2>
      <p className={s.oneSampleLede}>Every condition has one sample, so no difference can be tested: these are the values as measured.</p>
      <div className={s.samples} tabIndex={0} role="region" aria-label="Each condition’s sample, every measure">
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Condition</th>
              <th scope="col">Sample</th>
              {metrics.map((m) => (
                <th key={m.column} scope="col" className={s.num} title={m.help || undefined}>
                  {m.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.condition}>
                <th scope="row">{r.condition}</th>
                {/* whole: with one sample a condition, a name cut to what tells it apart ("(1)") says nothing */}
                <td>{r.sample}</td>
                {/* a count as the whole number it is ("3", never "3.00": paper supp 3) */}
                {r.values.map((v, i) => (
                  <td key={metrics[i]!.column} className={s.num}>
                    {v === null ? valueText(v, metrics[i]!) : sampleValue(v, metrics[i]!)}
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
