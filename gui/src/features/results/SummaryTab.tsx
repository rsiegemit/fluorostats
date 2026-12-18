import { useState, type CSSProperties } from "react";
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
import { SpheroidSection } from "./SpheroidSection";
import { ViabilityDepthSection, ViabilitySection } from "./ViabilitySections";
import { MoreViews, type MoreView } from "./MoreViews";
import { fileNamed, type Contrast, type MetricSpec, type StripGroup } from "./summaryModel";
import type { Table } from "@/api/types";
import { columnMetric } from "@/lib/metrics";
import { FigureSheet } from "./board/FigureSheet";
import { BoardOrientation, useBoardOrientation } from "./board/JournalDots";
import { OneSampleTable } from "./board/SamplesTable";
import { oneSampleRun } from "./board/oneSample";
import { ResultPanel, TrendSetup } from "./board/ResultPanel";
import { filesPerCondition, strongestMeasures } from "./board/findings";
import { isSecondary } from "./board/words";
import { EVERY_MEASURE, countsTimePoints, trendMetrics, type Board } from "./board/useBoard";
import s from "./SummaryTab.module.css";
import { PLACEHOLDER } from "./chartMargins";
import { primaryOnly } from "./tableCells";

/** The board's width (px) from which it takes three columns: each panel then still holds a chart of a few conditions at their pitch. */
const THREE_COLUMNS_W = 1320;

/**
 * The columns panel `i` of `n` spans on a board of `cols`: one; the last takes every column its row leaves only when its
 * chart is drawn in rows (`wide`, many conditions), which fill any width. A chart of a few columns keeps one board
 * column, never a narrow chart in a stretched card (r10 cells A-d). A measure whose values can lie beyond the stack
 * (`full`: λ, its bound and censored arrows) takes a whole row wherever it falls; the grid fills the gap it leaves.
 */
/** Panels up to this many sit two a row on any width: four in three columns would leave a lone card beside a 2/3-wide hole (aes A18, ld A-d). */
const TWO_ROWS_UP_TO = 4;

/** The board's columns: three on a wide board of more than `TWO_ROWS_UP_TO` panels, else two. */
export const boardColumns = (width: number, panels: number) => (width >= THREE_COLUMNS_W && panels > TWO_ROWS_UP_TO ? 3 : 2);

/**
 * The columns each panel spans on a board of `cols`, in the board's order (`full`: a measure whose values can lie
 * beyond the stack, λ, takes a whole row). The panels are placed as the grid places them (Board.module.css: dense, a
 * panel into the first free cell, a whole-row panel into the first empty row), and the last panel of any row left
 * short takes the rest of it: no row of the board ends in a hole (aes A18). A chart fills whatever width it is given.
 */
export function boardSpans(full: readonly boolean[], cols: number): number[] {
  const rows: (number | null)[][] = [];
  const free = (r: number) => rows[r]!.every((c) => c === null);
  full.forEach((whole, i) => {
    if (whole) {
      const r = rows.findIndex((_, k) => free(k));
      const row = r < 0 ? rows.length : r;
      if (r < 0) rows.push(Array<number | null>(cols).fill(null));
      rows[row]!.fill(i);
      return;
    }
    let r = rows.findIndex((row) => row.includes(null));
    if (r < 0) r = rows.push(Array<number | null>(cols).fill(null)) - 1;
    rows[r]![rows[r]!.indexOf(null)] = i;
  });
  const spans = full.map((whole) => (whole ? cols : 1));
  for (const row of rows) {
    const last = row.reduce<number>((at, c, k) => (c === null ? at : k), -1);
    if (last >= 0 && last < cols - 1 && !full[row[last]!]) spans[row[last]!] = cols - last;
  }
  return spans;
}

/**
 * Each measure whose value equals that of a measure before it in every row of `table`, with that measure; first the one the
 * run itself tested in its place (`ranAs`, the column its tests name: `Contrast.sameAs`), so the board and the run's tables
 * name the same measure, whatever order the board lists them in (r15 correctness N4).
 */
export function sameAsEarlier(table: Table, metrics: readonly MetricSpec[], ranAs: (column: string) => string | null = () => null): Map<string, MetricSpec> {
  const values = (column: string) => {
    const i = table.columns.indexOf(column);
    return i < 0 ? null : table.rows.map((r) => r[i] ?? null);
  };
  const out = new Map<string, MetricSpec>();
  metrics.forEach((m, i) => {
    const ran = metrics.find((e) => e.column === ranAs(m.column));
    if (ran) return void out.set(m.column, ran);
    const mine = values(m.column);
    if (!mine || mine.every((v) => v === null)) return;
    const twin = metrics.slice(0, i).find((e) => !out.has(e.column) && values(e.column)?.every((v, k) => v === mine[k]));
    if (twin) out.set(m.column, twin);
  });
  return out;
}

/** The column the run tested in a measure's place, its very values in every sample (`Contrast.sameAs`), or null. */
export const testedAs = (board: Pick<Board, "testsOf">) => (column: string) => board.testsOf(column).find((t) => t.sameAs)?.sameAs ?? null;

/** Whether a measure has anything to draw or say on a panel: a value, a value beyond the depths sampled, or a test that ran (never a panel only to say it has no value). */
export const hasPanel = (groups: readonly StripGroup[], tests: readonly Contrast[]) => tests.some((t) => t.q !== null) || groups.some((g) => g.points.length > 0 || (g.censoredAbove ?? 0) > 0);

/**
 * The measures of the one-sample table: the board's panels, then every other measure the run measured (an Euler number,
 * branches: paper supp 3), since with one sample a condition the table is the result; none twice (`same`).
 */
function oneSampleMeasures(panels: readonly MetricSpec[], board: Board, same: ReadonlyMap<string, MetricSpec>): MetricSpec[] {
  const rest = board.all.filter((m) => !panels.some((p) => p.column === m.column) && board.groupsOf(m.column).some((g) => g.n > 0));
  return [...panels, ...rest].filter((m) => !same.has(m.column));
}

/** The results board: one docked panel per measure, then the analysis's own views, then every test the run made. */
export function SummaryTab({ board }: { board: Board }) {
  const [boardRef, boardW] = useWidth<HTMLDivElement>();
  const orientation = useBoardOrientation();
  const figure = board.shown.find((m) => m.column === board.figure) ?? board.all.find((m) => m.column === board.figure);
  const metrics = trendMetrics(board.shown, (c) => board.testsOf(c).length > 0, board.optedIn, (c) => board.testsOf(c).some(isSecondary));
  // the panels in the results list's order (strongest first), so the board and its index read alike; a measure no
  // sample has a value for and no test is no panel (an empty card): its line in the results list says so (r10 ood L1)
  const panels = strongestMeasures(board.shown, board.testsOf, (c) => board.omnibusOf(c)?.q ?? null).filter((m) => hasPanel(board.groupsOf(m.column), board.testsOf(m.column)));
  const n = panels.length;
  const cols = boardColumns(boardW, n);
  const spans = boardSpans(
    panels.map((m) => !!columnMetric(m.column, board.tool).info.censored),
    cols,
  );
  // a measure with the very same value as one before it in every sample (objects counted = separate pieces) is said so, not drawn twice
  const same = sameAsEarlier(primaryOnly(board.table), panels, testedAs(board));
  // the view open below the board, also opened by the figure sheet's link to the effect-size charts
  const [view, setView] = useState<string | null>(null);
  const { single, alone } = oneSampleDesign(board);
  const showTests = () => {
    setView("tests");
    requestAnimationFrame(() => document.getElementById("tests-title")?.scrollIntoView({ block: "start" }));
  };
  return (
    <div className={s.page}>
      <BoardBar board={board} />
      {/* the spatial statistics, when the run measured spread and clustering, right under the board's header: never behind 14 cards (paper 4) */}
      <SpreadSection table={board.table} tool={board.tool} spec={board.spec} order={board.order} control={board.control} />
      {board.trend === EVERY_MEASURE && metrics.length > 0 && <TrendSetup board={board} metrics={metrics} />}
      {/* one sample per condition: nothing to test, so the values lead, side by side (r9 paper supp 7) */}
      {n > 0 && single && <OneSampleTable metrics={oneSampleMeasures(panels, board, same)} groupsOf={board.groupsOf} anchors={alone} />}
      {alone && n > 0 ? null : n === 0 ? (
        <p className={s.empty}>{board.shown.length ? "No sample has a value for the measures on the board; add another from the list on the left." : "No measure is on the board; add one from the list on the left."}</p>
      ) : (
        <BoardOrientation.Provider value={orientation}>
          <div ref={boardRef} className={s.board} style={{ "--board-cols": cols } as CSSProperties}>
            {/* the last panel of a row left short takes the rest of it (`boardSpans`) */}
            {panels.map((m, i) => (
              <ResultPanel key={m.column} board={board} metric={m} index={i} span={spans[i]} sameAs={same.get(m.column)} />
            ))}
          </div>
        </BoardOrientation.Provider>
      )}
      <MoreViews views={moreViews(board)} chosen={view} onChoose={setView} />
      {figure && <FigureSheet board={board} metric={figure} onClose={() => board.setFigure(null)} onShowTests={board.tests.length > 0 ? showTests : null} />}
    </div>
  );
}

/** The fewest samples a scatter of two measures says anything with: fewer are a dot or two, not a relation (design r4 R4-2). */
const SCATTER_MIN_SAMPLES = 3;

/**
 * One sample in each condition (`single`): its values are the result, as a table, and its means are those values; with one
 * condition alone (`alone`), a chart per measure would be a lone dot each, so the table is the board (design r3 R3-5).
 */
export function oneSampleDesign(board: Pick<Board, "groupsOf" | "spec">): { single: boolean; alone: boolean; samples: number } {
  const sampled = board.groupsOf(board.spec.labelColumn);
  const single = oneSampleRun(sampled);
  return { single, alone: single && sampled.filter((g) => g.nPrimary > 0).length === 1, samples: sampled.reduce((n, g) => n + g.nPrimary, 0) };
}

/** The run's views beyond the board, each offered when it draws something for this analysis: one at a time behind a switch (MoreViews).
    A run of one sample each has no Means view (the table above is its values) and no scatter of a dot or two (design r4 R4-2). */
function moreViews(board: Board): MoreView[] {
  const { single, samples } = oneSampleDesign(board);
  const { run, tool, spec, table, order, control } = board;
  const all = [...board.shown, ...board.all.filter((m) => !board.shown.some((s) => s.column === m.column))];
  // a time-lapse whose time points were counted as samples: the means are of time points, of so many files (r14 corr M-C)
  const timeFiles = countsTimePoints(run) ? filesPerCondition(table, spec.groupColumn, spec.labelColumn) : null;
  return [
    { key: "profiles", label: "Depth profiles", node: spec.profiles && fileNamed(run.files, spec.profiles) && <ProfilesSection run={run} spec={spec} order={order} control={control} /> },
    { key: "means", label: "Means", node: !single && <GroupSummarySection run={run} tool={tool} spec={spec} order={order} control={control} timeFiles={timeFiles} /> },
    { key: "fit", label: "Fit quality", node: <FitSection table={table} order={order} config={run.config} /> },
    { key: "sizes", label: "Structures", node: <SizesSection run={run} tool={tool} spec={spec} order={order} control={control} /> },
    { key: "partition", label: "Inside vs around", node: <PartitionSection run={run} spec={spec} order={order} control={control} /> },
    { key: "checks", label: "Checks", node: <ViabilitySection table={table} tool={tool} order={order} control={control} /> },
    { key: "depth", label: "By depth", node: <ViabilityDepthSection run={run} spec={spec} order={order} control={control} /> },
    { key: "objects", label: "Objects", node: <ObjectsSection run={run} tool={tool} spec={spec} order={order} control={control} /> },
    { key: "rings", label: "Rings", node: <RingsSection table={table} spec={spec} order={order} control={control} /> },
    { key: "spheroid", label: "Spheroid", node: <SpheroidSection run={run} perFile={table} order={order} control={control} /> },
    {
      key: "pairs",
      label: "Two measures",
      node: board.all.length >= 2 && samples >= SCATTER_MIN_SAMPLES && (
        <section className={s.section} aria-label="Two measures per sample">
          <SampleScatter table={table} spec={spec} metrics={all} order={order} control={control} />
        </section>
      ),
    },
    { key: "tests", label: "Tests", node: <EveryTest board={board} /> },
  ];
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
      <ContrastsTable tests={tests} metrics={metrics} caption="Every test, by measure and pair" />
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
        <Skeleton height={PLACEHOLDER.summary} />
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
