import type { AnalysisId, RunFile, Table } from "@/api/types";
import { metricInfo } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { PlainTable, WithTable, tableData } from "./CommandTables";
import { DotChart, KeyItem } from "./DotChart";
import { metricAxis, trendMeans, trendText, trendVerdict, trends, type Trend } from "./methodsModel";
import st from "./SummaryTab.module.css";
import s from "./charts.module.css";

/** One measure's group means in their order, each ± its SEM, with the trend tests above the plot. */
function TrendChart({ means, metric, trend, tool }: { means: Table; metric: string; trend: Trend; tool: AnalysisId | null }) {
  const rows = trendMeans(means).find((m) => m.metric === metric)?.rows ?? [];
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
export function TrendSection({ title, tests, means, tool = null }: { title: string; tests: RunFile; means: RunFile | null; tool?: AnalysisId | null }) {
  return (
    <section className={st.section} aria-label={title}>
      <h2 className={st.h2}>{title}</h2>
      <WithTable file={tests}>
        {(t) => {
          const found = trends(t);
          return (
            <>
              {found.map((tr) => (
                <p key={tr.metric} className={st.verdict}>
                  {trendVerdict(tr, metricInfo(tr.metric, tool).label)}
                </p>
              ))}
              <p className={st.lede}>
                Whether each measure rises or falls with the groups' order: Spearman's ρ between each value and its group's place in the order, and the Jonckheere–Terpstra test of an
                ordered trend. Both are two-sided; q corrects each test across the measures (Benjamini–Hochberg).
              </p>
              {means && <WithTable file={means}>{(m) => found.map((tr) => <TrendChart key={tr.metric} means={m} metric={tr.metric} trend={tr} tool={tool} />)}</WithTable>}
              <PlainTable table={t} tool={tool} />
            </>
          );
        }}
      </WithTable>
    </section>
  );
}
