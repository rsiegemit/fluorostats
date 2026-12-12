import { useState } from "react";
import { PLACEHOLDER } from "./chartMargins";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Field, Select, Skeleton } from "@/components";
import { fmtSig, sigFigureDecimals } from "@/lib/format";
import { columnMetric, labelWithUnit } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { DotChart, KeyItem, type DotRow } from "./DotChart";
import { groupSummaries, meanNote, smallSampleSpread, type GroupSummary } from "./chartModel";
import { samplesText, sigText, valueText } from "./board/words";
import { columnSpec, fileNamed, type MetricSpec, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import c from "./charts.module.css";

/** The section's name, which the depth profiles' view of the same means takes too. */
export const CONDITION_MEANS = "Condition means";

/** What the chart draws, in a few words ("Mean ± SD"); how an SD worked back from the run's SEM was found is its tooltip (r10 aesthetic 18). */
function SpreadHelp({ spread, derived, median }: { spread: GroupSummary["spread"]; derived: boolean; median: boolean }) {
  const text = `Mean ± ${spread}${median ? " and median" : ""}`;
  return derived ? <span title="SD worked out as the run's SEM × √n">{text}</span> : <>{text}</>;
}

/** A spread in its measure's style at its mean's decimals ("5.37 ± 0.05", never "± 0.0518": aes N12), without a unit for a share (it follows the mean's). */
const spreadText = (v: number | null, m: MetricSpec, mean: number | null) => {
  if (v === null) return null;
  const k = m.format === "percent" ? 100 : 1;
  return mean === null || mean === 0 ? sigText(v * k) : fmtSig(v * k, sigFigureDecimals(mean * k));
};

/** A measure that cannot go below 0 (a share, a fold change): its mean − spread is cut there, never a negative share drawn (r10 injection N7). */
const FLOORED: readonly MetricSpec["format"][] = ["percent", "fold"];

/** A condition's mean as a dot, ± its spread as a line (cut at 0 with a cap for a share), its median as a tick (when the table has one). */
export function summaryRows(summary: GroupSummary, m: MetricSpec): DotRow[] {
  return summary.points.map((p) => {
    const low = p.mean !== null && p.spread !== null ? p.mean - p.spread : null;
    const clipped = low !== null && low < 0 && FLOORED.includes(m.format);
    return {
      key: p.group,
      label: p.group,
      series: p.series,
      value: p.mean,
      low: clipped ? 0 : low,
      lowClipped: clipped,
      high: p.mean !== null && p.spread !== null ? p.mean + p.spread : null,
      median: p.median,
      note: meanNote(valueText(p.mean, m), spreadText(p.spread, m, p.mean), p.n === null ? "samples unknown" : samplesText(p.n)),
    };
  });
}

/** Each condition's mean ± spread of one measure, from the run's own condition summary table, the measure picked from a menu. */
export function GroupSummarySection({ run, tool, spec, order, control }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[]; control: string | null }) {
  const file = spec.groupSummary ? fileNamed(run.files, spec.groupSummary) : null;
  const table = useTable(file?.path ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!file) return null;
  const all = table.data ? groupSummaries(table.data, order, control).filter((g) => !columnMetric(g.metric, tool).info.bookkeeping) : [];
  const summary = all.find((g) => g.metric === chosen) ?? all.find((g) => spec.metrics.some((m) => g.metric === m || g.metric.startsWith(`${m}_`))) ?? all[0];
  return (
    <section className={s.section} aria-labelledby="condition-means-title">
      <h2 id="condition-means-title" className={s.h2}>
        {CONDITION_MEANS}
      </h2>
      {table.isPending ? (
        <Skeleton height={PLACEHOLDER.means} />
      ) : table.isError ? (
        <p className={s.lede}>
          {file.name} could not be read: {table.error.message}.
        </p>
      ) : !summary ? (
        <p className={s.lede}>{file.name} holds no condition means.</p>
      ) : (
        <SummaryChart summary={summary} all={all} tool={tool} onChoose={setChosen} />
      )}
    </section>
  );
}

function SummaryChart({ summary: written, all, tool, onChoose }: { summary: GroupSummary; all: GroupSummary[]; tool: AnalysisId; onChoose: (m: string) => void }) {
  const summary = smallSampleSpread(written);
  const m = columnSpec(tool, summary.metric);
  const rows = summaryRows(summary, m);
  const median = summary.points.some((p) => p.median !== null);
  const axis = (m.format === "number" ? labelWithUnit(m.label, m.unit) : m.label);
  const data = {
    columns: ["Condition", "n", "Mean", summary.spread, ...(median ? ["Median"] : [])],
    rows: summary.points.map((p) => [p.group, p.n ?? "—", valueText(p.mean, m), spreadText(p.spread, m, p.mean) ?? "—", ...(median ? [valueText(p.median, m)] : [])]),
  };
  return (
    <ChartFrame
      title={m.label}
      titleShown={false}
      help={<SpreadHelp spread={summary.spread} derived={summary !== written} median={median} />}
      data={data}
      controls={
        <Field label="Measure">
          <Select value={summary.metric} onChange={(e) => onChoose(e.target.value)} aria-label="Measure">
            {all.map((g) => (
              <option key={g.metric} value={g.metric}>
                {columnSpec(tool, g.metric).label}
              </option>
            ))}
          </Select>
        </Field>
      }
      legend={
        <ul className={c.keys} aria-label="Key">
          <KeyItem mark="filled">mean</KeyItem>
          <KeyItem mark="interval">{`± ${summary.spread}`}</KeyItem>
          {median && <KeyItem mark="median">median</KeyItem>}
        </ul>
      }
    >
      <DotChart rows={rows} axis={{ title: axis, format: m.format }} ariaLabel={`${m.label}, mean ± ${summary.spread} per condition. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}
