import { useState } from "react";
import { TableScroll } from "./TableScroll";
import { useAnalyses, useCommandOutputs, useJobs, useRun } from "@/api/hooks";
import type { AnalysisId, Run, RunFile, Table } from "@/api/types";
import { tableTool } from "@/lib/analyses";
import { metricInfo } from "@/lib/metrics";
import { Button, EmptyState, Notice } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { useRunLabel } from "@/features/jobs/runLabel";
import { basename, MISSING } from "@/lib/format";
import { ChartFrame } from "./ChartFrame";
import { PlainTable, WithTable, tableData } from "./CommandTables";
import { DotChart, KeyItem } from "./DotChart";
import { ScatterChart, type ReferenceLine } from "./ScatterChart";
import { fileNamed } from "./summaryModel";
import { useSourceConditions, type Conditions } from "./TrendSection";
import { conditionOrder, controlOf, parentRunOf } from "./board/runFacts";
import { anyInterval, conditionScoreRows, conditionScores, noIntervalNote, pooledText, seriesVerdict, summaryNoInterval } from "./scoreSeries";
import st from "./SummaryTab.module.css";
import ct from "./ContrastsTable.module.css";
import s from "./charts.module.css";
import { TOOLS } from "@/lib/tools";
import { CI_WORDS } from "@/lib/copy";
import { trendMinGroups } from "@/lib/trendMin";
import { columnLabel } from "@/lib/columnLabel";
import { estimateText, methodName, signed } from "./estimates";
import { agreementRows, agreementVerdict, biasRows, blandAltmanGroups, concordanceRows, inPoints, pointsInPercent, correlationRows, rankingRows, rankingTable, rankingVerdict, ratioVerdict, type Agreement } from "./agreementModel";
import { apByCondition, apRows, batchVerdict, pairingNote, isBatch, objectCounts, pairedRows, pairedVerdict, scoreRows, summaryScoreRows, validationVerdict } from "./scoringModel";

/** A chart's key: its dot, and its interval only when one is drawn (r15 quant walk S11). */
const IntervalKey = ({ value, interval = true }: { value: string; interval?: boolean }) => (
  <ul className={s.keys} aria-label="Key">
    <KeyItem mark="filled">{value}</KeyItem>
    {interval && <KeyItem mark="interval">{`${CI_WORDS} confidence interval`}</KeyItem>}
  </ul>
);

// The agreement charts' axes, short enough to fit beside the plot; the help above each names the methods in full.
const AXIS_DIFFERENCE = "Difference (1st − 2nd)";
const AXIS_MEAN = "Mean of the two methods";

/** The bias and limits of agreement of every row together, as lines across the Bland–Altman plot. */
function limitLines(all: Agreement | undefined): ReferenceLine[] {
  if (!all || all.bias.value === null) return [];
  const lines: ReferenceLine[] = [{ y: all.bias.value, label: `bias ${signed(all.bias.value)}` }];
  if (all.lower.value !== null) lines.push({ y: all.lower.value, label: `−1.96 SD ${signed(all.lower.value)}`, dashed: true });
  if (all.upper.value !== null) lines.push({ y: all.upper.value, label: `+1.96 SD ${signed(all.upper.value)}`, dashed: true });
  return lines;
}

/** Every subset's statistics, each estimate with its interval in brackets. */
function AgreementTable({ rows }: { rows: Agreement[] }) {
  const heads = ["Samples", "n", "Bias", "Lower limit", "Upper limit", "Lin's CCC", "ICC(A,1)"];
  return (
    <TableScroll label={`Agreement, with ${CI_WORDS} confidence intervals`}>
      <table className={ct.table} aria-label={`Agreement, with ${CI_WORDS} confidence intervals`}>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={h} scope="col" className={i > 0 ? ct.r : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.subset}>
              <th scope="row">{r.subset}</th>
              {[String(r.n ?? MISSING), ...[r.bias, r.lower, r.upper, r.ccc, r.icc].map(estimateText)].map((v, i) => (
                <td key={i} className={ct.r}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** Each subset's bias, its limits of agreement as the whisker: where the groups differ in how the methods compare. */
function BiasChart({ rows, summary, names: [a, b], pct }: { rows: Agreement[]; summary: Table; names: string[]; pct: boolean }) {
  const dots = biasRows(rows);
  const title = "Bias and limits of agreement, by group";
  return (
    <ChartFrame title={title} help={`The mean difference between the 1st method (${a}) and the 2nd (${b}) in each group of samples; the line through it spans its ${CI_WORDS} limits of agreement.`} data={tableData(summary)}>
      <DotChart rows={dots} axis={{ title: pct ? `${AXIS_DIFFERENCE}, percentage points` : AXIS_DIFFERENCE, format: "number", reference: 0 }} ariaLabel={`${title}. ${dots.map((d) => `${d.label}: ${d.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

/** Pearson's r and Spearman's ρ of each subset: how closely the methods rise together (not whether they agree). */
function CorrelationChart({ rows, summary }: { rows: Agreement[]; summary: Table }) {
  const dots = correlationRows(rows);
  const title = "Correlation of the two methods";
  return (
    <ChartFrame title={title} help="Pearson's r and Spearman's ρ: how closely the two rise together. A high correlation does not mean they agree; the bias and limits say that." data={tableData(summary)}>
      <DotChart rows={dots} axis={{ title: "Correlation", format: "number", domain: [-1, 1], reference: 0 }} ariaLabel={`${title}. ${dots.map((d) => `${d.label}, ${d.sub}: ${d.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

function AgreementCharts({ summary, points: rawPoints, tool, conditions }: { summary: Table; points: Table | null; tool: AnalysisId | null; conditions: Conditions }) {
  // with several methods ranked, the first one's against the reference (the others are in the ranking)
  const every = agreementRows(summary);
  const first = every.filter((r) => r.a === every[0]?.a);
  // each method by its measure's name in the analysis the table came from, not its column's
  const [ia, ib] = [metricInfo(first[0]?.a ?? "a", tool), metricInfo(first[0]?.b ?? "b", tool)];
  // two measures every other screen shows in % are compared in percentage points, not fractions
  const pct = ia.format === "percent" && ib.format === "percent";
  const rows = pct ? first.map(inPoints) : first;
  const points = rawPoints && pct ? pointsInPercent(rawPoints) : rawPoints;
  const all = rows[0];
  const [a, b] = [ia.label, ib.label] as const;
  const unit = pct ? "percentage points" : "";
  return (
    <>
      <p className={st.verdict}>{agreementVerdict(all, a, b, unit)}</p>
      <p className={st.lede}>Bland–Altman bias and {CI_WORDS} limits of agreement, Lin's concordance correlation and the intraclass correlation, each with its {CI_WORDS} confidence interval.</p>
      {points && (
        <ScatterChart
          title="Bland–Altman plot"
          help={`Each sample's difference between the 1st method (${a}) and the 2nd (${b}), against the mean of the two; the lines are the bias and the ${CI_WORDS} limits of agreement of every sample together.`}
          groups={blandAltmanGroups(points, conditions)}
          x={{ label: pct ? `${AXIS_MEAN} (%)` : AXIS_MEAN, format: "number" }}
          y={{ label: pct ? `${AXIS_DIFFERENCE}, percentage points` : AXIS_DIFFERENCE, format: "number" }}
          references={limitLines(all)}
        />
      )}
      <AgreementTable rows={rows} />
      {rows.length > 1 && <BiasChart rows={rows} summary={summary} names={[a, b]} pct={pct} />}
      <CorrelationChart rows={rows} summary={summary} />
      {(["ccc", "icc"] as const).map((which) => {
        const title = which === "ccc" ? "Concordance (Lin's CCC)" : "Intraclass correlation, ICC(A,1)";
        const dots = concordanceRows(rows, which);
        return (
          <ChartFrame key={which} title={title} help={`1 is perfect agreement; the line through each dot is its ${CI_WORDS} confidence interval.`} data={tableData(summary)} legend={<IntervalKey value={which === "ccc" ? "CCC" : "ICC"} interval={anyInterval(dots)} />}>
            <DotChart rows={dots} axis={{ title, format: "number", reference: 1 }} ariaLabel={`${title}. ${dots.map((d) => `${d.label}: ${d.note}`).join("; ")}`} />
          </ChartFrame>
        );
      })}
    </>
  );
}

/** Several methods ranked against one reference, first on the page: the answer, then each method's error ± its spread, then the numbers. */
function Ranking({ table, tool }: { table: Table; tool: AnalysisId | null }) {
  const rows = rankingRows(table, tool);
  const reference = table.rows[0]?.[table.columns.indexOf("reference")];
  const title = `Methods ranked against ${reference === undefined ? "the reference" : methodName(String(reference), tool)}`;
  return (
    <section className={st.section} aria-label="Methods ranked against the reference">
      <h2 className={st.h2}>{title}</h2>
      <p className={st.verdict}>{rankingVerdict(table, tool)}</p>
      <ChartFrame title={columnLabel("mae", null)} help={`Each method's mean absolute error against the reference, best first; the line spans ± the SD of its errors. Filled: no bias detected, neither by the one-sample t-test at a Bonferroni level nor by the ${CI_WORDS} CI of the mean error (not proof of none). Hollow: a bias by either.`} data={tableData(table)}>
        <DotChart rows={rows} axis={{ title: columnLabel("mae", null), format: "number", reference: 0 }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
      </ChartFrame>
      <PlainTable table={rankingTable(table, tool)} caption={title} tool={tool} />
    </section>
  );
}

/** The Summary of an agreement run: the Bland–Altman plot, the numbers, and CCC and ICC as charts; a ranking and ratios when asked for. */
export function AgreementSummary({ run }: { run: Run }) {
  const tool = tableTool(run.config, useAnalyses().data);
  const [summaryName, pointsName, rankingName, ratioName] = useCommandOutputs("agreement");
  const summary = summaryName ? fileNamed(run.files, summaryName) : null;
  const points = pointsName ? fileNamed(run.files, pointsName) : null;
  const ranking = rankingName ? fileNamed(run.files, rankingName) : null;
  const ratio = ratioName ? fileNamed(run.files, ratioName) : null;
  const conditions = useSourceConditions(run.config, run.path);
  if (!summary) return <EmptyState title="No agreement table here">This run wrote no agreement table.</EmptyState>;
  return (
    <div className={st.page}>
      {ranking && <WithTable file={ranking}>{(t) => <Ranking table={t} tool={tool} />}</WithTable>}
      <section className={st.section} aria-label={TOOLS.agreement.name}>
        <h2 className={st.h2}>{TOOLS.agreement.name}</h2>
        {ratio && <WithTable file={ratio}>{(t) => <p className={st.verdict}>{ratioVerdict(t, metricInfo(String(t.rows[0]?.[1] ?? "a"), tool).label, metricInfo(String(t.rows[0]?.[2] ?? "b"), tool).label)}</p>}</WithTable>}
        <WithTable file={summary}>{(t) => (points ? <WithTable file={points}>{(p) => <AgreementCharts summary={t} points={p} tool={tool} conditions={conditions} />}</WithTable> : <AgreementCharts summary={t} points={null} tool={tool} conditions={conditions} />)}</WithTable>
      </section>
    </div>
  );
}

function Scores({ table }: { table: Table }) {
  const rows = scoreRows(table);
  const c = objectCounts(table);
  const title = "Segmentation scores";
  const truth = c.tp !== null && c.fn !== null ? c.tp + c.fn : null;
  const help = `1 is a perfect match. At an overlap of ${c.iou ?? MISSING}: found ${c.tp ?? MISSING} of ${truth ?? MISSING} true objects, with ${c.fp ?? MISSING} extra.`;
  return (
    <ChartFrame title={title} help={help} data={tableData(table)}>
      <DotChart rows={rows} axis={{ title: "Score", format: "number", domain: [0, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

function ApChart({ table }: { table: Table }) {
  const rows = apRows(table);
  const title = "Average precision by overlap";
  return (
    <ChartFrame title={title} help="Found objects over found, missed and extra ones, when a match needs at least this overlap (IoU)." data={tableData(table)}>
      <DotChart rows={rows} axis={{ title: columnLabel("ap", null), format: "number", domain: [0, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

/** A whole folder's scores: each score's mean and interval, over every image and per condition. */
function MeanScores({ summary }: { summary: Table }) {
  const rows = summaryScoreRows(summary);
  const [interval, missing] = [anyInterval(rows), summaryNoInterval(summary)];
  const title = interval ? `Mean scores, with ${CI_WORDS} intervals` : "Mean scores";
  return (
    <ChartFrame title={title} help={`Each score's mean over the images${interval ? `, the line through it its ${CI_WORDS} bootstrap interval` : ""}; over every image, then per condition.${missing ? ` ${missing}` : ""}`} data={tableData(summary)} legend={<IntervalKey value="Mean" interval={interval} />}>
      <DotChart rows={rows} axis={{ title: "Score", format: "number", domain: [0, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}, ${r.sub}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

/** A whole folder's average precision at each overlap, averaged per condition. */
function ApByCondition({ table }: { table: Table }) {
  const rows = apByCondition(table);
  const title = "Average precision by overlap";
  return (
    <ChartFrame title={title} help="Found objects over found, missed and extra ones when a match needs at least this overlap (IoU), averaged over each condition's images." data={tableData(table)}>
      <DotChart rows={rows} axis={{ title: columnLabel("ap", null), format: "number", domain: [0, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}, ${r.sub}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
}

/** Two segmentations of the same images: each score's paired difference and its interval; `other` names the second. */
function PairedScores({ table, other }: { table: Table; other: string }) {
  const rows = pairedRows(table);
  const title = "Difference from the other segmentation";
  return (
    <>
      <p className={st.verdict}>{pairedVerdict(table, other)}</p>
      <ChartFrame title={title} help={`Each score's mean difference, image by image (this segmentation minus ${other})${anyInterval(rows) ? `; the line through it is its ${CI_WORDS} bootstrap interval` : ""}, and 0 is no difference.`} data={tableData(table)} legend={<IntervalKey value={columnLabel("mean_difference", null)} interval={anyInterval(rows)} />}>
        <DotChart rows={rows} axis={{ title: "Difference in score", format: "number", reference: 0 }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
      </ChartFrame>
    </>
  );
}

/** The conditions of the run whose label images were scored (its `pred`), in its order; none for any other folder. */
function useScoredRun(config: Run["config"]): { conditions: Conditions; source: Run["config"] } {
  const pred = typeof config?.pred === "string" ? config.pred : null;
  const jobs = useJobs().data;
  const isRun = !!pred && !!jobs?.some((j) => j.output_dir === pred);
  const source = useRun(isRun ? pred : null).data?.config ?? null;
  return { conditions: { order: conditionOrder(source), control: controlOf(source) }, source };
}

/** The other segmentation a score was compared with (its `against`), by its run's name when it is one of the app's runs. */
function useOtherName(config: Run["config"]): string {
  const against = typeof config?.against === "string" ? config.against : null;
  const job = useJobs().data?.find((j) => j.output_dir === against);
  const label = useRunLabel();
  if (job) return label(job).title;
  return against ? `“${basename(against)}”` : "the other segmentation";
}

/** The fewest conditions a trend is tested over (a trend of two is their comparison). */

/** A folder scored in several conditions: each one's F1 first, in their order, the pooled F1 after it, and a trend one step away. */
function SeriesScores({ summary, perImage, run, scored, iou }: { summary: Table; perImage: string; run: Run; scored: ReturnType<typeof useScoredRun>; iou: number | null }) {
  const { conditions } = scored;
  const [trend, setTrend] = useState(false);
  const scores = conditionScores(summary, conditions.order);
  const order = scores.map((c) => c.condition);
  const [f1, dice] = [conditionScoreRows(scores, "f1", order, conditions.control), conditionScoreRows(scores, "dice", order, conditions.control)];
  const missing = noIntervalNote(scores);
  const chart = (title: string, rows: typeof f1, column: string) => (
    <ChartFrame title={title} help={`Each condition's mean ${columnLabel(column, null)} over its images, in the conditions' order; the line through it is its ${CI_WORDS} bootstrap interval, when it has enough images for one.${missing ? ` ${missing}` : ""}`} data={tableData(summary)} legend={<IntervalKey value="Mean" interval={anyInterval(rows)} />}>
      <DotChart rows={rows} axis={{ title: columnLabel(column, null), format: "number", domain: [0, 1] }} ariaLabel={`${title}. ${rows.map((r) => `${r.label}: ${r.note}`).join("; ")}`} />
    </ChartFrame>
  );
  return (
    <>
      <p className={st.verdict}>{seriesVerdict(scores, iou)}</p>
      <p className={st.lede}>{pooledText(summary, iou)}</p>
      {chart("F1 by condition", f1, "f1")}
      {chart("Dice by condition", dice, "dice")}
      {scores.length >= trendMinGroups() && (
        <p className={st.lede}>
          <Button size="sm" onClick={() => setTrend(true)}>
            Test a trend across the conditions…
          </Button>
        </p>
      )}
      {trend && <CommandDialog command="stats" input={perImage} run={parentRunOf({ path: run.path, config: scored.source })} given={{ group: "condition", metrics: ["f1", "dice"], analyses: ["trend"] }} onClose={() => setTrend(false)} />}
    </>
  );
}

/** The Summary of a validate run: the answer first, then its scores and the average precision at each overlap; a whole folder's means, per condition, and its comparison with another segmentation. */
export function ValidateSummary({ run }: { run: Run }) {
  const [scoresName, apName, summaryName, , pairedName] = useCommandOutputs("validate");
  const file = (name: string | undefined) => (name ? fileNamed(run.files, name) : null);
  const [scores, ap, summary, paired] = [file(scoresName), file(apName), file(summaryName), file(pairedName)];
  if (!scores) return <EmptyState title="No scores here">This run wrote no table of scores.</EmptyState>;
  const iou = typeof run.config?.iou === "number" ? run.config.iou : null;
  return <ValidateBody run={run} scores={scores} ap={ap} summary={summary} paired={paired} iou={iou} />;
}

function ValidateBody({ run, scores, ap, summary, paired, iou }: { run: Run; scores: RunFile; ap: RunFile | null; summary: RunFile | null; paired: RunFile | null; iou: number | null }) {
  const scored = useScoredRun(run.config);
  const other = useOtherName(run.config);
  return (
    <div className={st.page}>
      <section className={st.section} aria-label="Segmentation against the ground truth">
        <h2 className={st.h2}>Segmentation against the ground truth</h2>
        {summary ? (
          <WithTable file={summary}>
            {(t) => (
              <>
                {conditionScores(t).length ? <SeriesScores summary={t} perImage={scores.path} run={run} scored={scored} iou={iou} /> : <p className={st.verdict}>{batchVerdict(t, iou)}</p>}
                <WithTable file={scores}>{(all) => (pairingNote(all, run.config?.unmatched) ? <Notice>{pairingNote(all, run.config?.unmatched)}</Notice> : null)}</WithTable>
                <MeanScores summary={t} />
              </>
            )}
          </WithTable>
        ) : (
          <WithTable file={scores}>
            {(t) => (
              <>
                <p className={st.verdict}>{validationVerdict(t)}</p>
                <Scores table={t} />
              </>
            )}
          </WithTable>
        )}
        {ap && <WithTable file={ap}>{(t) => (isBatch(t) ? <ApByCondition table={t} /> : <ApChart table={t} />)}</WithTable>}
      </section>
      {paired && (
        <section className={st.section} aria-label="Compared with another segmentation">
          <h2 className={st.h2}>Compared with another segmentation</h2>
          <WithTable file={paired}>{(t) => <PairedScores table={t} other={other} />}</WithTable>
        </section>
      )}
      <section className={st.section} aria-label="Scores of each image">
        <h2 className={st.h2}>{summary ? "Scores of each image" : "Scores"}</h2>
        <WithTable file={scores}>{(t) => <PlainTable table={t} caption={summary ? "Scores of each image" : "Scores"} />}</WithTable>
      </section>
    </div>
  );
}
