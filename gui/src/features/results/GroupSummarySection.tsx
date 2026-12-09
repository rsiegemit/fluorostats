import { useState } from "react";
import { useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Field, Select, Skeleton } from "@/components";
import { columnMetric } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { DotChart, KeyItem, type DotRow } from "./DotChart";
import { formatValue } from "./StripPlot";
import { groupSummaries, type GroupSummary } from "./chartModel";
import { columnSpec, fileNamed, type MetricSpec, type SummarySpec } from "./summaryModel";
import s from "./SummaryTab.module.css";
import c from "./charts.module.css";

const SPREAD_WORDS = { SD: "standard deviation (SD)", SEM: "standard error of the mean (SEM)" } as const;

/** A condition's mean as a dot, ± its spread as a line, its median as a tick (when the table has one). */
function summaryRows(summary: GroupSummary, m: MetricSpec): DotRow[] {
  return summary.points.map((p) => ({
    key: p.group,
    label: p.group,
    series: p.series,
    value: p.mean,
    low: p.mean !== null && p.spread !== null ? p.mean - p.spread : null,
    high: p.mean !== null && p.spread !== null ? p.mean + p.spread : null,
    median: p.median,
    note: `${formatValue(p.mean, m.format, m.unit)} ± ${formatValue(p.spread, m.format, m.unit)} (${summary.spread}), n = ${p.n ?? "—"}`,
  }));
}

/** Each condition's mean ± spread of one measure, from the run's own condition summary table, the measure picked from a menu. */
export function GroupSummarySection({ run, tool, spec, order }: { run: Run; tool: AnalysisId; spec: SummarySpec; order: string[] }) {
  const file = spec.groupSummary ? fileNamed(run.files, spec.groupSummary) : null;
  const table = useTable(file?.path ?? null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!file) return null;
  const all = table.data ? groupSummaries(table.data, order).filter((g) => !columnMetric(g.metric, tool).info.bookkeeping) : [];
  const summary = all.find((g) => g.metric === chosen) ?? all.find((g) => spec.metrics.some((m) => g.metric === m || g.metric.startsWith(`${m}_`))) ?? all[0];
  return (
    <section className={s.section} aria-labelledby="condition-means-title">
      <h2 id="condition-means-title" className={s.h2}>
        Condition means
      </h2>
      {table.isPending ? (
        <Skeleton height={160} />
      ) : table.isError ? (
        <p className={s.lede}>
          {file.name} could not be read: {table.error.message}.
        </p>
      ) : !summary ? (
        <p className={s.lede}>{file.name} holds no condition means.</p>
      ) : (
        <SummaryChart summary={summary} all={all} tool={tool} file={file.name} onChoose={setChosen} />
      )}
    </section>
  );
}

function SummaryChart({ summary, all, tool, file, onChoose }: { summary: GroupSummary; all: GroupSummary[]; tool: AnalysisId; file: string; onChoose: (m: string) => void }) {
  const m = columnSpec(tool, summary.metric);
  const rows = summaryRows(summary, m);
  const median = summary.points.some((p) => p.median !== null);
  const axis = m.format === "number" && m.unit ? `${m.label} (${m.unit})` : m.label;
  const data = {
    columns: ["Condition", "n", "Mean", summary.spread, ...(median ? ["Median"] : [])],
    rows: summary.points.map((p) => [p.group, p.n ?? "—", formatValue(p.mean, m.format, m.unit), formatValue(p.spread, m.format, m.unit), ...(median ? [formatValue(p.median, m.format, m.unit)] : [])]),
  };
  return (
    <ChartFrame
      title={m.label}
      help={`Each condition's mean ± ${SPREAD_WORDS[summary.spread]}${median ? " and median" : ""}, as the run wrote them in ${file}.`}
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
