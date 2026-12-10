import type { AnalysisId, Run, RunFile, Table } from "@/api/types";
import { useJobs, useRun } from "@/api/hooks";
import { dirname } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { PlainTable, WithTable, tableData } from "./CommandTables";
import { DotChart, KeyItem } from "./DotChart";
import { conditionOrder, controlOf } from "./board/runFacts";
import { metricAxis, trendHeadline, trendMeans, trendText, trendVerdict, trends, type Trend } from "./methodsModel";
import st from "./SummaryTab.module.css";
import s from "./charts.module.css";

/** The conditions of the run whose table a stats run read: its order and control, so each keeps its colour from there. */
export interface Conditions {
  order: readonly string[];
  control: string | null;
}

/** The conditions of the run a stats run read its table from (a run of this app whose folder holds it); none for any other table. */
export function useSourceConditions(config: Run["config"]): Conditions {
  const table = typeof config?.table === "string" ? config.table : null;
  const folder = table ? dirname(table) : null;
  const jobs = useJobs().data;
  const isRun = !!folder && !!jobs?.some((j) => j.output_dir === folder);
  const source = useRun(isRun ? folder : null).data?.config ?? null;
  return { order: conditionOrder(source), control: controlOf(source) };
}

/** One measure's group means in their order, each ± its SEM, with the trend tests above the plot. */
function TrendChart({ means, metric, trend, tool, conditions }: { means: Table; metric: string; trend: Trend; tool: AnalysisId | null; conditions: Conditions }) {
  const rows = trendMeans(means, conditions.order, conditions.control).find((m) => m.metric === metric)?.rows ?? [];
  const title = `${metricInfo(metric, tool).label}: means in order`;
  const tests = trendText(trend);
  const legend = (
    <ul className={s.keys} aria-label="Key">
      <KeyItem mark="filled">mean</KeyItem>
      <KeyItem mark="interval">± SEM (the Summary's condition means show ± SD)</KeyItem>
    </ul>
  );
  return (
    <ChartFrame title={title} help={`Top to bottom in the order given. ${tests}.`} data={tableData(means, (r) => r[means.columns.indexOf("metric")] === metric)} legend={legend}>
      <DotChart rows={rows} axis={metricAxis(metric, tool)} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.value ?? "no value"}`).join("; ")}. ${tests}`} />
    </ChartFrame>
  );
}

/** trend.csv and trend_means.csv: per measure, the means against the order and the two trend tests. */
export function TrendSection({ title, tests, means, tool = null, conditions }: { title: string; tests: RunFile; means: RunFile | null; tool?: AnalysisId | null; conditions: Conditions }) {
  return (
    <section className={st.section} aria-label={title}>
      <h2 className={st.h2}>{title}</h2>
      <WithTable file={tests}>
        {(t) => {
          const found = trends(t);
          const headline = trendHeadline(found, (m) => metricInfo(m, tool).label);
          return (
            <>
              {headline && <p className={st.verdict}>{headline}</p>}
              {/* one answer at verdict size; each measure's own line beneath it, at body size */}
              <ul className={st.verdicts} aria-label="Each measure">
                {found.map((tr) => (
                  <li key={tr.metric}>{trendVerdict(tr, metricInfo(tr.metric, tool).label)}</li>
                ))}
              </ul>
              <p className={st.lede}>
                Whether each measure rises or falls with the groups' order: Spearman's ρ between each value and its group's place in the order, and the Jonckheere–Terpstra test of an
                ordered trend. Both are two-sided; q corrects each test across the measures (Benjamini–Hochberg).
              </p>
              {means && <WithTable file={means}>{(m) => found.map((tr) => <TrendChart key={tr.metric} means={m} metric={tr.metric} trend={tr} tool={tool} conditions={conditions} />)}</WithTable>}
              <PlainTable table={t} tool={tool} />
            </>
          );
        }}
      </WithTable>
    </section>
  );
}
