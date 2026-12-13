import type { AnalysisId, Table } from "@/api/types";
import { metricInfo, labelWithUnit } from "@/lib/metrics";
import { ChartFrame, type ChartData } from "./ChartFrame";
import { DotChart, KeyItem, type DotRow } from "./DotChart";
import type { SamplesNeeded } from "./commandModel";
import { foldRows, meanForests, neededRows, rowsVerdict, statisticRows, welchEffects, welchForests, welchVerdict } from "./statsRows";
import st from "./SummaryTab.module.css";
import { formatCell, typeColumns } from "./tableModel";
import s from "./charts.module.css";
import { CI_WORDS } from "@/lib/copy";
import { PILOT_SAMPLES, columnLabel } from "@/lib/columnLabel";
import { SIGNIFICANT } from "@/features/results/board/words";

/** A results table's own cells as the chart's data table, each column under its name in words (`rename` first). */
const tableData = (t: Table, rename: Record<string, string> = {}, first: readonly string[] = []): ChartData => {
  const typed = typeColumns(t);
  const cols = [...typed.filter((c) => first.includes(c.name)).sort((x, y) => first.indexOf(x.name) - first.indexOf(y.name)), ...typed.filter((c) => !first.includes(c.name))];
  return { columns: cols.map((c) => rename[c.name] ?? columnLabel(c.name, null)), rows: t.rows.map((r) => cols.map((c) => formatCell(r[c.index], c))) };
};

/** A fold change's groups as its chart reads them (b ÷ a): the numerator, then the denominator, never "first" and "second". */
const FOLD_GROUPS = { group_b: "Numerator", group_a: "Denominator" };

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
    title: "Each factor's effect (Scheirer–Ray–Hare H)",
    help: "H for each measure and source of variation: further right is stronger evidence that the source matters.",
    axis: "H (rank test statistic)",
  },
} as const;

/** stouffer.csv or scheirer_ray_hare.csv: the test statistic per row, significance (q < 0.05) as a diamond. */
export function StatisticChart({ table, kind, tool = null }: { table: Table; kind: "stouffer" | "srh"; tool?: AnalysisId | null }) {
  const rows = statisticRows(table, kind, tool);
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
export function FoldChart({ table, tool = null }: { table: Table; tool?: AnalysisId | null }) {
  const rows = foldRows(table, tool);
  const title = columnLabel("fold_change_median", null);
  return (
    <>
      <p className={st.verdict}>{rowsVerdict(rows, "interval", 1)}</p>
      <ChartFrame
        title={title}
        help="Each row reads as written: the median of the group named first divided by that of the group named after the ÷. Right of the line at 1×, the group named first is higher. The line through each dot is its bootstrap interval."
        data={tableData(table, FOLD_GROUPS, ["metric", "group_b", "group_a"])}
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
export function MeanForests({ table, tool = null }: { table: Table; tool?: AnalysisId | null }) {
  return (
    <>
      {meanForests(table).map(({ metric, rows }) => {
        const info = metricInfo(metric, tool);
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

/** welch.csv: per measure, each pair's difference of the means (treated − control) with its 95% interval, t and df; Cliff's δ is the rank tests'. */
export function WelchChart({ table, order, control, tool }: { table: Table; order: readonly string[]; control: string | null; tool: AnalysisId | null }) {
  const effects = welchEffects(table, order, control);
  return (
    <>
      <p className={st.verdict}>{welchVerdict(effects, tool)}</p>
      {welchForests(effects).map(({ metric, rows }) => {
        const info = metricInfo(metric, tool);
        const title = `${info.label}: difference of the means`;
        return (
          <ChartFrame
            key={metric}
            title={title}
            help={`Mean of the first condition minus the second (the control second), with its ${CI_WORDS} confidence interval from Welch's t-test: right of 0 the first is higher.`}
            data={tableData({ ...table, rows: table.rows.filter((r) => r[table.columns.indexOf("metric")] === metric) })}
            legend={
              <ul className={s.keys} aria-label="Key">
                <KeyItem mark="filled">{`q < ${SIGNIFICANT}`}</KeyItem>
                <KeyItem mark="hollow">{`q ≥ ${SIGNIFICANT}`}</KeyItem>
                <KeyItem mark="interval">{`${CI_WORDS} confidence interval`}</KeyItem>
              </ul>
            }
          >
            <DotChart rows={rows} axis={{ title: `Difference of the means${info.format === "number" && info.unit ? ` (${info.unit})` : ""}`, format: info.format, reference: 0 }} ariaLabel={`${title}. ${describe(rows)}`} />
          </ChartFrame>
        );
      })}
    </>
  );
}
