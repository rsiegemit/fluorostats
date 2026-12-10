import { Link } from "react-router-dom";
import { useJobs, useTable } from "@/api/hooks";
import type { Job } from "@/api/types";
import { dirname } from "@/lib/format";
import { fmtWhen, resultsHref, runStart } from "@/features/jobs/jobModel";
import { Button, Skeleton } from "@/components";
import { orderedSeries } from "@/features/commands/commandModel";
import { ContrastsTable } from "./ContrastsTable";
import { EffectChart } from "./EffectChart";
import { FitSection, ProfilesSection } from "./DepthSections";
import { PartitionSection, SizesSection } from "./DomainsSections";
import { GroupSummarySection } from "./GroupSummarySection";
import { SampleScatter } from "./SampleCharts";
import { SpreadSection } from "./SpreadSection";
import { ObjectsSection, RingsSection } from "./ObjectsSections";
import { ViabilityDepthSection, ViabilitySection } from "./ViabilitySections";
import { fileNamed, type Contrast, type MetricSpec } from "./summaryModel";
import { FigureSheet } from "./board/FigureSheet";
import { ResultPanel, TrendSetup } from "./board/ResultPanel";
import { runCaveat } from "./board/findings";
import { EVERY_MEASURE, trendMetrics, type Board } from "./board/useBoard";
import s from "./SummaryTab.module.css";

/** The results board: one docked panel per measure, then the analysis's own views, then every test the run made. */
export function SummaryTab({ board }: { board: Board }) {
  const { run, tool, spec, table, order, control } = board;
  const figure = board.shown.find((m) => m.column === board.figure) ?? board.all.find((m) => m.column === board.figure);
  const caveat = runCaveat(board.tests);
  return (
    <div className={s.page}>
      {caveat && board.shown.length > 0 && <p className={s.caveat}>{caveat}</p>}
      <SeriesPrompt board={board} />
      {board.shown.length === 0 ? (
        <p className={s.empty}>No measure is on the board; add one from the list on the left.</p>
      ) : (
        <div className={s.board}>
          {board.shown.map((m, i) => (
            // an odd last panel takes the whole row: no empty cell beside it
            <ResultPanel key={m.column} board={board} metric={m} index={i} alone={i === board.shown.length - 1 && i % 2 === 0} />
          ))}
        </div>
      )}
      {spec.profiles && fileNamed(run.files, spec.profiles) && <ProfilesSection run={run} spec={spec} order={order} control={control} />}
      <GroupSummarySection run={run} tool={tool} spec={spec} order={order} />
      <FitSection table={table} order={order} config={run.config} />
      <SizesSection run={run} tool={tool} spec={spec} order={order} control={control} />
      <PartitionSection run={run} spec={spec} order={order} control={control} />
      <ViabilitySection table={table} tool={tool} order={order} control={control} />
      <ViabilityDepthSection run={run} spec={spec} order={order} control={control} />
      <ObjectsSection run={run} tool={tool} spec={spec} order={order} control={control} />
      <RingsSection table={table} spec={spec} order={order} control={control} />
      <SpreadSection table={table} tool={tool} />
      {board.all.length >= 2 && (
        <section className={s.section} aria-label="Two measures per sample">
          <SampleScatter table={table} spec={spec} metrics={[...board.shown, ...board.all.filter((m) => !board.shown.some((s) => s.column === m.column))]} order={order} control={control} />
        </section>
      )}
      <EveryTest board={board} />
      {figure && <FigureSheet board={board} metric={figure} onClose={() => board.setFigure(null)} />}
    </div>
  );
}

/**
 * Conditions that form a dose or time series (4 h, 12 h, 24 h, 72 h): the pairwise tests miss
 * what such a run asks, so its trend is offered at the top, on every measure on the board the run
 * tested, each with its own q; the result heads them with the strongest.
 */
function SeriesPrompt({ board }: { board: Board }) {
  const series = orderedSeries(board.groupsOf(board.spec.labelColumn).map((g) => g.name), board.control);
  const metrics = trendMetrics(board.shown, (c) => board.testsOf(c).length > 0);
  const last = useLastTrend(board.run.path);
  if (board.trend === EVERY_MEASURE && metrics.length) return <TrendSetup board={board} metrics={metrics} />;
  if (!series || !metrics.length || board.trend) return null;
  return (
    <p className={`${s.caveat} ${s.series}`}>
      These conditions may form an ordered series ({series.join(" → ")}; check the order when you set up the trend): a trend test asks whether a measure rises or falls along it, which pairwise tests do not.
      {last && <Link to={resultsHref(last.id)}>{`See the trend tested ${fmtWhen(runStart(last))}`}</Link>}
      <Button size="sm" onClick={() => board.setTrend(EVERY_MEASURE)}>
        {metrics.length > 1 ? `Test a trend in all ${metrics.length} measures` : "Test a trend"}
      </Button>
    </p>
  );
}

/** The newest finished trend test run on one of this run's tables (a side run written beside it), or null. */
function useLastTrend(path: string): Job | null {
  const jobs = useJobs().data ?? [];
  const trends = jobs.filter((j) => j.kind === "stats" && j.status === "succeeded" && j.label.startsWith("Trend") && !!j.source && dirname(j.source) === path);
  return trends.reduce<Job | null>((a, j) => (!a || runStart(j) > runStart(a) ? j : a), null);
}

/** Why there are no test rows (every pair of conditions is tested when it can be). */
function noTestsText(nGroups: number): string {
  if (nGroups < 2) return "There is only one condition, so there is nothing to compare.";
  return "No test could be run: each condition needs at least two samples with a value.";
}

/** Every test charted (Cliff's δ per measure and pair), then listed. */
function EveryTestBody({ tests, metrics }: { tests: Contrast[]; metrics: MetricSpec[] }) {
  return (
    <>
      <EffectChart tests={tests} metrics={metrics} />
      <ContrastsTable tests={tests} metrics={metrics} />
    </>
  );
}

/** Every test the run made, charted and in one table: the one home for its contrasts. */
function EveryTest({ board }: { board: Board }) {
  const file = fileNamed(board.run.files, board.spec.comparisons);
  const contrasts = useTable(file?.path ?? null);
  if (!file) return null;
  const nGroups = board.groupsOf(board.spec.labelColumn).length;
  return (
    <section className={s.section} aria-labelledby="tests-title">
      <h2 id="tests-title" className={s.h2}>
        Every test in this run
      </h2>
      {contrasts.isPending ? (
        <Skeleton height={120} />
      ) : contrasts.isError ? (
        <p className={s.lede}>
          The tests ({board.spec.comparisons}) could not be read: {contrasts.error.message}.
        </p>
      ) : board.tests.length === 0 ? (
        <p className={s.lede}>{noTestsText(nGroups)}</p>
      ) : (
        <EveryTestBody tests={board.tests} metrics={board.all} />
      )}
    </section>
  );
}
