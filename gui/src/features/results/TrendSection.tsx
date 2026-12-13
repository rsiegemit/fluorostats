import type { AnalysisId, Job, Run, RunFile, Table } from "@/api/types";
import { orderOf } from "@/lib/trendOrder";
import { isAnalysisKind } from "@/lib/runName";
import { useJobs, useRun, useTable } from "@/api/hooks";
import { Notice } from "@/components";
import { dirname, MISSING } from "@/lib/format";
import { axisTitle, columnMetric, metricInfo } from "@/lib/metrics";
import { ChartFrame } from "./ChartFrame";
import { trendMinGroups } from "@/lib/trendMin";
import { trendCorrectionText } from "./trendCorrection";
import { PlainTable, WithTable, tableData } from "./CommandTables";
import { DotChart, KeyItem } from "./DotChart";
import { boardColour } from "./GroupSummarySection";
import { conditionOrder, controlColor, controlOf } from "./board/runFacts";
import { comparesAcross, mixedDepthNote } from "./board/findings";
import { chartNumbers, meanText, type ChartNumbers } from "./board/dotScales";
import type { DotRow } from "./DotChart";
import type { StripGroup, ValueFormat } from "./summaryModel";
import { deltaText, isClear, statText } from "./board/words";
import st from "./SummaryTab.module.css";
import tt from "./TablesTab.module.css";
import s from "./charts.module.css";
import { orderedSeries } from "@/lib/series";
import { metricAxis } from "./estimates";
import { censoredNote, censoredSamples, orderTested, trendHeadline, trendMeans, trendMeansText, trendText, trendVerdict, trends, type Trend } from "./trendModel";

/** The conditions of the run whose table a stats run read: its order and control, so each keeps its colour from there. */
export interface Conditions {
  order: readonly string[];
  control: string | null;
  /** The table is a run's own (a side run on it): its tests were chosen after that run, outside its own tests. */
  afterRun?: boolean;
  /** The source run's colour for its control, when the user chose one. */
  controlColor?: string | null;
  /** Measures whose values do not compare between the table's samples (`notComparable`): never in an answer. */
  notComparable?: readonly string[];
  /** Whether a pair of conditions' stacks reach one depth for a `notComparable` column: their test compares like with like. */
  sameDepth?: (column: string, a: string, b: string) => boolean;
  /** Why, as the board says it. */
  depthNote?: string | null;
}

/** The folder of the analysis run a side run (at `path`) descends from, through its parents; null for none. */
export function originRun(jobs: readonly Job[], path: string | null): string | null {
  const seen = new Set<string>();
  let job = jobs.find((j) => j.output_dir === path);
  while (job?.parent && !seen.has(job.id)) {
    seen.add(job.id);
    const parent = jobs.find((j) => j.id === job!.parent);
    if (parent && isAnalysisKind(parent.kind)) return parent.output_dir;
    job = parent;
  }
  return null;
}

/**
 * A stats run's own order of its groups, for a table no run of this app wrote: the order it was given (a trend's, as
 * its dialog set it), else its groups as a series in the order that dialog offers (the base first: `orderedSeries`), so
 * every pair reads the later group against the earlier, as the dialog says (r14 walk-4). Empty when neither applies.
 */
export function ownOrder(config: Run["config"]): string[] {
  const listed = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const given = listed(config?.order);
  return given.length ? given : (orderedSeries(listed(config?.groups), null) ?? []);
}

/** The conditions of the run a stats run read its table from (a run of this app whose folder holds it); none for any other table. */
export function useSourceConditions(config: Run["config"], path: string | null = null): Conditions {
  const table = typeof config?.table === "string" ? config.table : null;
  const folder = table ? dirname(table) : null;
  const jobs = useJobs().data ?? [];
  const isRun = !!folder && jobs.some((j) => j.output_dir === folder);
  // a table made from a run's (another table's columns added to it) is in no run's folder: the run it came from, through
  // the side runs' parents, gives the conditions their colours and control (`path`: the run shown)
  const origin = isRun ? folder : originRun(jobs, path);
  const source = useRun(origin).data?.config ?? null;
  const read = useTable(table).data ?? null;
  const order = conditionOrder(source);
  return { order: order.length ? order : ownOrder(config), control: controlOf(source), afterRun: isRun, controlColor: controlColor(source), ...notComparable(read, config?.metrics, config?.group) };
}

/**
 * The measures a stats run tested whose values do not compare between all samples in the table it read (`comparesAcross`:
 * a full depth over stacks of different depths, which its depth run itself tests only between stacks of one depth), the
 * board's note on them, and which pairs of conditions (in `group`) do reach one depth: only their tests are read in the
 * answer above the tables, as the run reads its own (r14 walk-6 N2).
 */
export function notComparable(table: Table | null, metrics: unknown, group: unknown = "group"): Pick<Conditions, "notComparable" | "depthNote" | "sameDepth"> {
  if (!table) return {};
  const asked = Array.isArray(metrics) && metrics.length ? metrics.map(String) : table.columns;
  const out = asked.filter((m) => table.columns.includes(m) && !comparesAcross(table, m));
  if (!out.length) return {};
  const gi = table.columns.indexOf(typeof group === "string" ? group : "group");
  const sameDepth = (column: string, a: string, b: string) => {
    const ci = table.columns.indexOf(column);
    const rows = table.rows.filter((r) => [a, b].includes(String(r[gi])) && typeof r[ci] === "number" && Number.isFinite(r[ci]));
    return gi >= 0 && comparesAcross({ columns: table.columns, rows }, column);
  };
  return { notComparable: out, depthNote: mixedDepthNote(table, out[0]!), sameDepth };
}

/** A stats run's note when it tested a full depth over stacks of different depths (`notComparable`): read only in its table. */
export function DepthNote({ conditions, tool }: { conditions: Conditions; tool: AnalysisId | null }) {
  const out = conditions.notComparable ?? [];
  if (!out.length || !conditions.depthNote) return null;
  const names = out.map((m) => metricInfo(m, tool).label).join("; ");
  return (
    <div className={st.noticeInset}>
      <Notice title="Full-depth values do not compare">{`${conditions.depthNote} ${names}: the answers above the tables read only tests between conditions whose stacks reach one depth.`}</Notice>
    </div>
  );
}

/** Why the run's trend of a right-censored measure (λ) was not tested, from its trend.csv (`trend`): the row's reason; null when it was tested or none ran. */
export function censoredTrendReason(trend: Table | null | undefined): string | null {
  if (!trend) return null;
  const at = (name: string) => trend.columns.indexOf(name);
  // the table API sends an empty cell as "" (r13 corr M6), a hand-built table may hold null
  const blank = (v: unknown) => v === null || v === undefined || v === "";
  const row = trend.rows.find((r) => !!columnMetric(String(r[at("metric")] ?? "")).info.censored && blank(r[at("p")]) && !blank(r[at("reason")]));
  // the banner says "not tested as a trend" itself: the reason's own ": not a trend" is not said twice in its parenthesis (r14 corr L-b)
  return row ? String(row[at("reason")]).replace(/:\s*not a trend$/, "") : null;
}

/** A stats run's note on λ values beyond the depths sampled in its source table (right-censored, so left out of its tests); none when there are none.
    When the run's trend did not test λ (`trend`, its trend.csv), the note says why, never that the trend rests on the measured samples. */
export function CensoringNote({ config, trend = null }: { config: Run["config"]; trend?: RunFile | null }) {
  const path = typeof config?.table === "string" ? config.table : null;
  const table = useTable(path).data;
  const notTested = censoredTrendReason(useTable(trend?.path ?? null).data) ?? undefined;
  const n = table ? censoredSamples(table, config?.metrics) : 0;
  // inset as the board's notices are, so its icon starts on the content's edge (r10 walk-5 L15)
  return n > 0 ? (
    <div className={st.noticeInset}>
      <Notice title="Some λ values lie beyond the stack">{censoredNote(n, notTested)}</Notice>
    </div>
  ) : null;
}

/** A trend chart's notation (`chartNumbers`), from its means as the board's from its conditions' means: "368 k", "51.2 k" (r14 walk-6 N4). */
export const trendNumbers = (rows: readonly DotRow[], format: ValueFormat): ChartNumbers => chartNumbers(rows.map((r) => ({ mean: r.value, points: [] }) as unknown as StripGroup), format);

/** One measure's group means in their order, each ± its SEM, with the trend tests above the plot. */
function TrendChart({ means, metric, trend, tool, conditions }: { means: Table; metric: string; trend: Trend; tool: AnalysisId | null; conditions: Conditions }) {
  const rows = trendMeans(means, conditions.order, conditions.control, boardColour(conditions.order, conditions.control, conditions.controlColor ?? null)).find((m) => m.metric === metric)?.rows ?? [];
  const title = `${metricInfo(metric, tool).label}: means in order`;
  const tests = trendText(trend);
  // the board's notation for the means, ticks and words alike ("368 k" on a "100 k" axis: r14 walk-6 N4)
  const axis = metricAxis(metric, tool);
  const numbers = trendNumbers(rows, axis.format);
  const legend = (
    <ul className={s.keys} aria-label="Key">
      <KeyItem mark="filled">mean</KeyItem>
      <KeyItem mark="interval">± SEM</KeyItem>
    </ul>
  );
  return (
    <ChartFrame title={title} help={`Top to bottom in the order given. ${tests}.`} data={tableData(means, (r) => r[means.columns.indexOf("metric")] === metric)} legend={legend}>
      <DotChart rows={rows} axis={{ ...axis, numbers }} ariaLabel={`${title}. ${trendMeansText(rows, (v) => meanText({ mean: v, points: [] }, axis.format, numbers))}. ${tests}`} />
    </ChartFrame>
  );
}

/** A measure's trend in a few words for the table under the answer: its direction when the ordered-trend test
    (Jonckheere–Terpstra; Spearman's when it alone ran) is clear, else why there is none to read. */
export function trendDirection(tr: Trend): string {
  if (tr.rhoP === null && tr.jtP === null) return "Not tested";
  const ran = orderOf(tr).length;
  if ((tr.missing?.length ?? 0) > 0 || (tr.nGroups ?? ran) < trendMinGroups()) return `Not read: ${tr.nGroups ?? ran} of ${ran + (tr.missing?.length ?? 0)} groups`;
  const [q, sign] = tr.jtQ !== null ? [tr.jtQ, tr.z ?? 0] : [tr.rhoQ, tr.rho ?? 0];
  if (!isClear(q) || sign === 0) return "No clear trend";
  return sign > 0 ? "Rises" : "Falls";
}

/** A measure's row in the trend table: its name with its unit, as the dialog and the chart's axis say it (r15 quant walk N-L3). */
export const trendRowLabel = (metric: string, tool: AnalysisId | null) => axisTitle(metricInfo(metric, tool));

/** A q in the trend table's columns: at least two significant figures, trailing zeros kept, so "0.030" stands beside
    "0.032" (r15 quant walk N-L5); `statText`'s own figures near the clear level, and its scientific form, as given. */
export function trendQText(v: number | null): string {
  const t = statText(v);
  return /^0\.0*[1-9]$|^[1-9]$/.test(t) ? Number(t).toPrecision(2) : t;
}

/** Each measure's trend in one row (measure, direction, the ordered-trend test's q, Spearman's ρ and its q, n): read
    under the answer in place of a sentence per measure. */
function TrendTable({ found, labelOf }: { found: readonly Trend[]; labelOf: (metric: string) => string }) {
  const q = (v: number | null) => (v === null ? MISSING : trendQText(v));
  return (
    <div className={tt.scroll} tabIndex={0} role="region" aria-label="Each measure">
      <table className={tt.table}>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Direction</th>
            {/* numbers' headers aligned as their cells, short, the tests named in full on hover and in the lede below */}
            <th scope="col" className={tt.num} title="Jonckheere–Terpstra test of an ordered trend, q">
              Trend q
            </th>
            <th scope="col" className={tt.num} title="Spearman's ρ">
              ρ
            </th>
            <th scope="col" className={tt.num} title="Spearman's ρ, q">
              ρ q
            </th>
            <th scope="col" className={tt.num}>
              n
            </th>
          </tr>
        </thead>
        <tbody>
          {found.map((tr) => (
            <tr key={tr.metric}>
              <th scope="row">
                {labelOf(tr.metric)}
              </th>
              <td>{trendDirection(tr)}</td>
              <td className={tt.num}>{q(tr.jtQ)}</td>
              <td className={tt.num}>{tr.rho === null ? MISSING : deltaText(tr.rho)}</td>
              <td className={tt.num}>{q(tr.rhoQ)}</td>
              <td className={tt.num}>{tr.n ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The trends' answer, what the tests are, each measure's chart and the table; a measure whose tests left groups out (no value) says which. */
function TrendBody({ tests, means, tool, conditions }: { tests: Table; means: Table | null; tool: AnalysisId | null; conditions: Conditions }) {
  const gi = means ? means.columns.indexOf("group") : -1;
  const groups = means && gi >= 0 ? [...new Set(means.rows.map((r) => String(r[gi] ?? "")))] : [];
  const found = trends(tests, groups);
  const headline = trendHeadline(found.filter((tr) => !conditions.notComparable?.includes(tr.metric)), (m) => metricInfo(m, tool).label);
  const tested = orderTested(found, (m) => metricInfo(m, tool).label);
  return (
    <>
      {headline && <p className={st.verdict}>{headline}</p>}
      {/* one answer at verdict size; under it each measure in a row of a compact table, never a sentence each
          repeating the answer; a single measure's one sentence is its answer */}
      {headline ? (
        <TrendTable found={found} labelOf={(m) => trendRowLabel(m, tool)} />
      ) : (
        <ul className={st.verdicts} aria-label="Each measure">
          {found.map((tr) => (
            <li key={tr.metric}>{trendVerdict(tr, metricInfo(tr.metric, tool).label)}</li>
          ))}
        </ul>
      )}
      {tested && <p className={st.lede}>{tested}</p>}
      <p className={st.lede}>
        Whether each measure rises or falls with the groups' order: Spearman's ρ between each value and its group's place in the order, and the Jonckheere–Terpstra test of an ordered trend.
        Both are two-sided; {trendCorrectionText(tests)}.
      </p>
      {means && found.map((tr) => <TrendChart key={tr.metric} means={means} metric={tr.metric} trend={tr} tool={tool} conditions={conditions} />)}
      <PlainTable table={tests} caption="Trend tests of each measure" tool={tool} />
    </>
  );
}

/** trend.csv and trend_means.csv: per measure, the means against the order and the two trend tests. */
export function TrendSection({ title, tests, means, tool = null, conditions }: { title: string; tests: RunFile; means: RunFile | null; tool?: AnalysisId | null; conditions: Conditions }) {
  return (
    <section className={st.section} aria-label={title}>
      <h2 className={st.h2}>{title}</h2>
      <WithTable file={tests}>{(t) => (means ? <WithTable file={means}>{(m) => <TrendBody tests={t} means={m} tool={tool} conditions={conditions} />}</WithTable> : <TrendBody tests={t} means={null} tool={tool} conditions={conditions} />)}</WithTable>
    </section>
  );
}
