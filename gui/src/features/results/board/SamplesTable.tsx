import type { MetricSpec, StripGroup } from "../summaryModel";
import { sampleName, valueText } from "./words";
import s from "./Board.module.css";

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** A measure's values as CSV, one row per sample, exactly as the run wrote them. */
export function samplesCsv(metric: MetricSpec, groups: readonly StripGroup[]): string {
  const rows = groups.flatMap((g) => g.points.map((p) => [g.name, p.label, p.aux ? "extra field" : "sample", String(p.value)]));
  return [["condition", "sample", "role", metric.column], ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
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
