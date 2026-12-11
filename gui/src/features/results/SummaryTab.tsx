import type { CSSProperties } from "react";
import { useTable } from "@/api/hooks";
import { Skeleton } from "@/components";
import { BoardBar } from "./BoardBar";
import { useWidth } from "./hooks";
import { ContrastsTable } from "./ContrastsTable";
import { EffectChart } from "./EffectChart";
import { FitSection, ProfilesSection } from "./DepthSections";
import { PartitionSection, SizesSection } from "./DomainsSections";
import { GroupSummarySection } from "./GroupSummarySection";
import { SampleScatter } from "./SampleCharts";
import { SpreadSection } from "./SpreadSection";
import { ObjectsSection, RingsSection } from "./ObjectsSections";
import { primaryRows, ViabilityDepthSection, ViabilitySection } from "./ViabilitySections";
import { fileNamed, type Contrast, type MetricSpec } from "./summaryModel";
import type { Table } from "@/api/types";
import { FigureSheet } from "./board/FigureSheet";
import { ResultPanel, TrendSetup } from "./board/ResultPanel";
import { strongestMeasures } from "./board/findings";
import { EVERY_MEASURE, trendMetrics, type Board } from "./board/useBoard";
import s from "./SummaryTab.module.css";

/** The board's width (px) from which it takes three columns: each panel then still holds a chart of a few conditions at their pitch. */
const THREE_COLUMNS_W = 1320;

/** The columns panel `i` of `n` spans on a board of `cols`: one, or for the last, every column its row leaves. */
export const lastSpan = (i: number, n: number, cols: number) => (i === n - 1 ? cols - (i % cols) : 1);

/** Each measure whose value equals that of a measure before it in every row of `table`, with that measure. */
export function sameAsEarlier(table: Table, metrics: readonly MetricSpec[]): Map<string, MetricSpec> {
  const values = (column: string) => {
    const i = table.columns.indexOf(column);
    return i < 0 ? null : table.rows.map((r) => r[i] ?? null);
  };
  const out = new Map<string, MetricSpec>();
  metrics.forEach((m, i) => {
    const mine = values(m.column);
    if (!mine || mine.every((v) => v === null)) return;
    const twin = metrics.slice(0, i).find((e) => !out.has(e.column) && values(e.column)?.every((v, k) => v === mine[k]));
    if (twin) out.set(m.column, twin);
  });
  return out;
}

/** The results board: one docked panel per measure, then the analysis's own views, then every test the run made. */
export function SummaryTab({ board }: { board: Board }) {
  const { run, tool, spec, table, order, control } = board;
  const [boardRef, boardW] = useWidth<HTMLDivElement>();
  const figure = board.shown.find((m) => m.column === board.figure) ?? board.all.find((m) => m.column === board.figure);
  const metrics = trendMetrics(board.shown, (c) => board.testsOf(c).length > 0, board.optedIn);
  const cols = boardW >= THREE_COLUMNS_W ? 3 : 2;
  const n = board.shown.length;
  // the panels in the results list's order (strongest first), so the board and its index read alike
  const panels = strongestMeasures(board.shown, board.testsOf, (c) => board.omnibusOf(c)?.q ?? null);
  // a measure with the very same value as one before it in every sample (objects counted = separate pieces) is said so, not drawn twice
  const same = sameAsEarlier(primaryRows(board.table), panels);
  return (
    <div className={s.page}>
      <BoardBar board={board} />
      {board.trend === EVERY_MEASURE && metrics.length > 0 && <TrendSetup board={board} metrics={metrics} />}
      {n === 0 ? (
        <p className={s.empty}>No measure is on the board; add one from the list on the left.</p>
      ) : (
        <div ref={boardRef} className={s.board} style={{ "--board-cols": cols } as CSSProperties}>
          {/* the last panel takes what its row leaves, so no half-empty row ends the board (its chart keeps its own pitch) */}
          {panels.map((m, i) => (
            <ResultPanel key={m.column} board={board} metric={m} index={i} span={lastSpan(i, n, cols)} sameAs={same.get(m.column)} />
          ))}
        </div>
      )}
      {spec.profiles && fileNamed(run.files, spec.profiles) && <ProfilesSection run={run} spec={spec} order={order} control={control} />}
      <GroupSummarySection run={run} tool={tool} spec={spec} order={order} control={control} />
      <FitSection table={table} order={order} config={run.config} />
      <SizesSection run={run} tool={tool} spec={spec} order={order} control={control} />
      <PartitionSection run={run} spec={spec} order={order} control={control} />
      <ViabilitySection table={table} tool={tool} order={order} control={control} />
      <ViabilityDepthSection run={run} spec={spec} order={order} control={control} />
      <ObjectsSection run={run} tool={tool} spec={spec} order={order} control={control} />
      <RingsSection table={table} spec={spec} order={order} control={control} />
      <SpreadSection table={table} tool={tool} spec={spec} order={order} control={control} />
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
