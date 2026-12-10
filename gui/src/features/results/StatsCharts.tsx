import type { Table } from "@/api/types";
import { metricInfo, labelWithUnit } from "@/lib/metrics";
import { ChartFrame, type ChartData } from "./ChartFrame";
import { DotChart, KeyItem, type DotRow } from "./DotChart";
import type { SamplesNeeded } from "./commandModel";
import { SIGNIFICANT, foldRows, meanForests, neededRows, rowsVerdict, statisticRows } from "./statsRows";
import st from "./SummaryTab.module.css";
import { formatCell, typeColumns } from "./tableModel";
import s from "./charts.module.css";
import { PILOT_SAMPLES, columnLabel } from "./columnNames";

/** A results table's own cells as the chart's data table. */
const tableData = (t: Table): ChartData => {
  const cols = typeColumns(t);
  return { columns: t.columns, rows: t.rows.map((r) => cols.map((c) => formatCell(r[c.index], c))) };
};

const describe = (rows: readonly DotRow[]) =>
  rows
    .slice(0, 12)
    .map((r) => `${r.label}${r.sub ? ` (${r.sub})` : ""}: ${r.note ?? ""}`)
    .join("; ");

const SignificanceKey = () => (
  <ul className={s.keys} aria-label="Key">
    <KeyItem mark="filled">{`q < ${SIGNIFICANT}`}</KeyItem>
    <KeyItem mark="hollow">{`q ≥ ${SIGNIFICANT}`}</KeyItem>
  </ul>
);

const STATISTIC = {
  stouffer: {
    title: "Pooled evidence across strata (Stouffer Z)",
    help: "Each measure's per-stratum p-values pooled into one Z: further right is stronger evidence of a difference. Z has no direction here (the p-values were two-sided).",
    axis: "Stouffer Z",
  },
  srh: {
    title: "Each factor's effect (Scheirer-Ray-Hare H)",
    help: "H for each measure and source of variation: further right is stronger evidence that the source matters.",
    axis: "H (rank test statistic)",
  },
} as const;

/** stouffer.csv or scheirer_ray_hare.csv: the test statistic per row, significance (q < 0.05) as a diamond. */
export function StatisticChart({ table, kind }: { table: Table; kind: "stouffer" | "srh" }) {
  const rows = statisticRows(table, kind);
  const w = STATISTIC[kind];
  return (
    <>
      <p className={st.verdict}>{rowsVerdict(rows, "q")}</p>
      <ChartFrame title={w.title} help={w.help} data={tableData(table)} legend={<SignificanceKey />}>
        <DotChart rows={rows} axis={{ title: w.axis, format: "number", reference: kind === "stouffer" ? 0 : undefined }} ariaLabel={`${w.title}. ${describe(rows)}`} />
      </ChartFrame>
    </>
  );
}

/** bootstrap_fold_change.csv: each fold change of the medians with its bootstrap interval, the line at 1× meaning no change. */
export function FoldChart({ table }: { table: Table }) {
  const rows = foldRows(table);
  const title = columnLabel("fold_change_median", null);
  return (
    <>
      <p className={st.verdict}>{rowsVerdict(rows, "interval", 1)}</p>
      <ChartFrame
        title={title}
        help="Median of the second group divided by the first: right of the line at 1× the second is higher. The line through each dot is its bootstrap interval."
        data={tableData(table)}
        legend={
          <ul className={s.keys} aria-label="Key">
            <KeyItem mark="filled">fold change</KeyItem>
            <KeyItem mark="interval">bootstrap interval</KeyItem>
          </ul>
        }
      >
        <DotChart rows={rows} axis={{ title: "Fold change (×)", format: "fold", reference: 1 }} ariaLabel={`${title}. ${describe(rows)}`} />
      </ChartFrame>
    </>
  );
}

/** bootstrap_mean.csv: per measure, each group's mean with its bootstrap interval. */
export function MeanForests({ table }: { table: Table }) {
  return (
    <>
      {meanForests(table).map(({ metric, rows }) => {
        const info = metricInfo(metric);
        const title = `${info.label}: group means`;
        return (
          <ChartFrame key={metric} title={title} help="Each group's mean; the line through it is its bootstrap interval." data={tableData({ ...table, rows: table.rows.filter((r) => r[table.columns.indexOf("metric")] === metric) })}>
            <DotChart rows={rows} axis={{ title: (info.format === "number" ? labelWithUnit(info.label, info.unit) : info.label), format: info.format }} ariaLabel={`${title}. ${describe(rows)}`} />
          </ChartFrame>
        );
      })}
    </>
  );
}

/** power_summary.csv: samples needed per group for each measure; an open dot where even the largest size tried fell short. */
export function NeededChart({ rows: needed, target }: { rows: SamplesNeeded[]; target: number | null }) {
  const rows = neededRows(needed);
  const title = columnLabel("n_required", null);
  const data = {
    columns: [columnLabel("metric", null), "Comparison", PILOT_SAMPLES, title],
    rows: needed.map((r, i) => [rows[i]!.label, r.pair, r.pilot, rows[i]!.note ?? ""]),
  };
  return (
    <ChartFrame title={title} help={`The fewest samples per group that reach ${target !== null ? `${Math.round(target * 100)} %` : "the target"} power.`} data={data} legend={
      <ul className={s.keys} aria-label="Key">
        <KeyItem mark="filled">samples needed</KeyItem>
        <KeyItem mark="hollow">not reached at the largest size tried</KeyItem>
      </ul>
    }>
      <DotChart rows={rows} axis={{ title: "Samples per group", format: "number", domain: [0, Math.max(1, ...rows.map((r) => r.value ?? 0)) + 1] }} ariaLabel={`${title}. ${describe(rows)}`} />
    </ChartFrame>
  );
}
