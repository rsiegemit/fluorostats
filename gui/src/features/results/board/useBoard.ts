import { isClear } from "@/lib/format";
import { useState } from "react";
import type { TOOLS } from "@/lib/tools";
import { useSearchParams } from "react-router-dom";
import { useAnalyses, useTable } from "@/api/hooks";
import { summarySpec } from "@/lib/analyses";
import { measuresLeftOut } from "@/lib/dataNotes";
import { metricInfo } from "@/lib/metrics";
import type { AnalysisId, Omnibus, Run, Table } from "@/api/types";
import { boardMetrics, chartableMetrics, optInColumns, contrastLabel, fileNamed, orientContrasts, parseContrasts, smallestN, stripGroups, type Contrast, type MetricSpec, type StripGroup, type SummarySpec } from "../summaryModel";
import { type ChosenColors, chosenColors, conditionOrder, controlOf, stackPaths } from "./runFacts";
import { useChosenMetrics } from "./useChosenMetrics";
import { CONDITION_COLOURS, conditionColors } from "@/lib/color";
import { defaultPair, type Pair } from "./compare";
import { omnibusFromTable, useOmnibus } from "./omnibus";
import { familyOf, isSecondary, testsOf, type TestFamily } from "./words";
import { comparesAcross, filesPerCondition, findingPair, pseudoReplicated, strongestMeasures, testColumn } from "./findings";
import { twinTests } from "./twinTests";
import { reasonInWords, sameValuesColumn, sameValuesWords } from "@/lib/sameValues";
import { orderedSeries } from "@/lib/series";

/** A tool opened in place on one result's panel. */
export type PanelTool = "compare" | "plan";

export interface OpenTool {
  column: string;
  tool: PanelTool;
}

/** Everything the board and its index read: the measures, their samples and tests, and what is open. */
export interface Board {
  run: Run;
  tool: AnalysisId;
  spec: SummarySpec;
  table: Table;
  perSamplePath: string;
  order: string[];
  control: string | null;
  stacks: Map<string, string>;
  all: MetricSpec[];
  shown: MetricSpec[];
  toggle: (column: string, on: boolean) => void;
  resetMeasures: () => void;
  /** Every test of the run. */
  tests: Contrast[];
  /** The tests a measure's q values were corrected across (its correction family). */
  familyOf: (column: string) => TestFamily;
  /** The columns of the measures the run's settings switched on (opt-in measures). */
  optedIn: Set<string>;
  /** The names of the measures the run tested in its main family, for a panel that has no test (a secondary-family measure is tested apart). */
  testedNames: string[];
  /** The unit each tested measure's name was tested in ("Mean cluster area" → "px"), for a measure shown in another. */
  testedUnits: Map<string, string>;
  testsOf: (column: string) => Contrast[];
  /** A measure's Kruskal–Wallis test across its conditions (three or more), q corrected across the tested measures. */
  omnibusOf: (column: string) => Omnibus | undefined;
  groupsOf: (column: string) => StripGroup[];
  /** The fewest samples any condition has. */
  minN: number;
  open: OpenTool | null;
  setOpen: (o: OpenTool | null) => void;
  /** The pair Compare and Plan open on for a measure: the one last chosen in either, else Compare's default (`defaultPair`). */
  pairOf: (column: string) => Pair | null;
  setPair: (column: string, pair: Pair | null) => void;
  figure: string | null;
  setFigure: (column: string | null) => void;
  /** The measure whose trend across the conditions is being set up (the stats command's trend), `EVERY_MEASURE`, or null. */
  trend: string | null;
  setTrend: (column: string | null) => void;
}

/** `Board.trend` for a trend of every measure on the board the run tested at once. */
export const EVERY_MEASURE = "*";

/**
 * The measures a trend of the whole board tests: those on it the run tested, then those on it the user switched on
 * for the run (`optedIn`, such as the signal left at a depth), which are never left out; every one on it when the
 * run tested none. An angle is never one: a rank trend of an angle means nothing (`circular`).
 */
export function trendMetrics(shownAll: readonly MetricSpec[], tested: (column: string) => boolean, optedIn: ReadonlySet<string> = new Set(), apart: (column: string) => boolean = () => false): string[] {
  const shown = shownAll.filter((m) => !m.circular);
  // a measure the run tested only in its own family (switched on for it) is never corrected together with the main ones:
  // the trend leaves it unticked, as the board lists it apart (lead decision 1; r13 walk-4 N4)
  const main = shown.filter((m) => tested(m.column) && !apart(m.column));
  const own = main.length ? main : shown.filter((m) => tested(m.column));
  if (!own.length) return shown.map((m) => m.column);
  return [...own, ...shown.filter((m) => !tested(m.column) && optedIn.has(m.column))].map((m) => m.column);
}

/**
 * The tool the board's address asks for (`?tool=compare|plan|figure`, from the palette), open on the board's strongest
 * measure, first in its results list (`strongestMeasures`: by the pairs' tests and the test across all conditions,
 * `overallQ`), else the first shown; nothing for another word or a board with no measure.
 */
export function toolFromAddress(
  tool: string | null,
  shown: readonly MetricSpec[],
  testsOf: (column: string) => Contrast[],
  overallQ: (column: string) => number | null = () => null,
): { open: OpenTool | null; figure: string | null } {
  const column = (strongestMeasures(shown, testsOf, overallQ)[0] ?? shown[0])?.column;
  if (!column) return { open: null, figure: null };
  if (tool === "compare" || tool === "plan") return { open: { column, tool }, figure: null };
  return { open: null, figure: tool === "figure" ? column : null };
}

type BoardState ={ status: "none" } | { status: "loading" } | { status: "error"; message: string; file: string } | { status: "ready"; args: BoardTables };

/** The board of a finished analysis run: loads its per-sample table and tests. */
export function useBoard(run: Run, tool: AnalysisId | null): BoardState {
  const catalog = useAnalyses();
  const spec = tool ? summarySpec(tool, catalog.data) : null;
  const perSample = spec ? fileNamed(run.files, spec.perSample) : null;
  const contrastsFile = spec ? fileNamed(run.files, spec.comparisons) : null;
  const table = useTable(perSample?.path ?? null);
  const contrasts = useTable(contrastsFile?.path ?? null);
  // the Kruskal–Wallis tests the run wrote (omnibus.csv, three or more conditions): the board says the file's numbers
  const omnibusFile = spec?.omnibus ? fileNamed(run.files, spec.omnibus) : null;
  const omnibus = useTable(omnibusFile?.path ?? null);
  if (tool && catalog.isPending) return { status: "loading" };
  if (!tool || !spec || !perSample) return { status: "none" };
  if (table.isPending || (contrastsFile && contrasts.isPending) || (omnibusFile && omnibus.isPending)) return { status: "loading" };
  if (table.isError) return { status: "error", message: table.error.message, file: spec.perSample };
  const tests = contrasts.data ? parseContrasts(contrasts.data) : [];
  return { status: "ready", args: { run, tool, spec, table: table.data, perSamplePath: perSample.path, tests, omnibusTable: omnibus.data ?? null } };
}

/** The loaded tables a board is built over: with the run's omnibus.csv when it wrote one (null: an older run, tested here). */
export type BoardTables = Pick<Board, "run" | "tool" | "spec" | "table" | "perSamplePath" | "tests"> & { omnibusTable?: Table | null };

/** Whether a run counted a time-lapse's time points as samples (its notes say so). */
export const countsTimePoints = (run: Run) => Array.isArray(run.config?.notes) && run.config.notes.some((n) => (n as { code?: unknown } | null)?.code === "time_points_as_samples");

/** The run's tests as every view reads them: treated against control; none read as clear when time points were counted as samples. */
function readTests(args: BoardTables, order: string[], control: string | null, pseudo: boolean): Contrast[] {
  const oriented = orientContrasts(args.tests, order, control).map((t) => sameValuesTest(t, args.tool));
  return pseudo ? pseudoReplicated(oriented, filesPerCondition(args.table, args.spec.groupColumn, args.spec.labelColumn)) : oriented;
}

/** A test the run left out for a measure before it with its very values (`sameValuesColumn`): that measure named, and its
    reason in words; any other test as it is (r15 correctness N4). */
function sameValuesTest(t: Contrast, tool: AnalysisId): Contrast {
  const twin = sameValuesColumn(t.reason, t.metric, t.window !== "");
  return twin ? { ...t, sameAs: twin, reason: sameValuesWords(twin, tool) } : t;
}

/** The unit each tested measure's name was tested in. */
const testedUnitsOf = (tests: readonly Contrast[], all: readonly MetricSpec[]) =>
  new Map(
    tests
      .filter((t) => t.p !== null)
      .flatMap((t) => {
        const unit = all.find((m) => m.column === t.metric)?.unit ?? metricInfo(t.metric).unit;
        return unit ? [[contrastLabel(t, all), unit] as const] : [];
      }),
  );

/**
 * The board's colour of each condition: one whose colour the user chose (`chosen`) in that colour; else its colour among every
 * condition of the run (`pick`: lib/color `conditionColors` on screen, `conditionFigureColors` on paper, over `order`):
 * a step of an ordered series along the ramp, or past CONDITION_COLOURS the one first colour for every condition, as the run's figures
 * draw them (colors.py `board_colors`). Up to CONDITION_COLOURS categorical conditions keep their series' colour token
 * (the same swatch, and it follows the theme).
 */
export function boardColours(groups: readonly StripGroup[], order: readonly string[], control: string | null, chosen: ChosenColors, pick: (names: readonly string[], ordered: boolean, control: string | null) => string[]): StripGroup[] {
  const ordered = orderedSeries(order, control) !== null;
  const many = order.filter((n) => n !== control).length > CONDITION_COLOURS;
  const colours = ordered || many ? pick(order, ordered, control) : [];
  return groups.map((g) => {
    if (chosen[g.name]) return { ...g, color: chosen[g.name] };
    if (g.name === control) return g;
    const color = colours[order.indexOf(g.name)] ?? "";
    return color ? { ...g, color } : g;
  });
}

/**
 * Each measure's conditions as the board draws them (`Board.groupsOf`): in the board's colours (`boardColours`), and,
 * when the run counted a time-lapse's time points as samples, with the files they are of (r10 correctness L3).
 */
function boardGroups({ run, spec, table }: BoardTables, order: string[], control: string | null, pseudo: boolean): (column: string) => StripGroup[] {
  const chosen = chosenColors(run.config);
  const files = pseudo ? filesPerCondition(table, spec.groupColumn, spec.labelColumn) : null;
  return (column) => boardColours(stripGroups(table, spec, column, order, control), order, control, chosen, conditionColors).map((g) => (files?.has(g.name) ? { ...g, files: files.get(g.name)! } : g));
}

/** The trend tool's name in an address (`?tool=trend`), its key among the board's tools. */
const TREND_TOOL: keyof typeof TOOLS = "trend";

/** The tool open on the board and the measure a figure is made of: at first those the address asks for (`?tool=`, from
    the palette: `toolFromAddress`), and again when the palette asks while the board is shown. */
function useAskedTool(shown: readonly MetricSpec[], tests: (column: string) => Contrast[], overallQ: (column: string) => number | null) {
  const [params] = useSearchParams();
  const toolAsked = params.get("tool");
  const ask = () => toolFromAddress(toolAsked, shown, tests, overallQ);
  const [open, setOpen] = useState<OpenTool | null>(() => ask().open);
  const [figure, setFigure] = useState<string | null>(() => ask().figure);
  const [toolSeen, setToolSeen] = useState(toolAsked);
  if (toolAsked !== toolSeen) {
    setToolSeen(toolAsked);
    const asked = ask();
    if (asked.open || asked.figure) {
      setOpen(asked.open);
      setFigure(asked.figure);
    }
  }
  return { open, setOpen, figure, setFigure };
}

/**
 * The main measures the headline counts as differing across all conditions (`boardCaveat`) that are not among `shown`: the
 * board shows them too, so "Strongest first" lists each one before any measure with no clear difference, never under
 * "N more measures" (r13 walk-4 N2).
 */
export function countedOffBoard(all: readonly MetricSpec[], shown: readonly MetricSpec[], tests: readonly Contrast[], table: Pick<Table, "columns" | "rows">, overallQ: (column: string) => number | null): MetricSpec[] {
  const secondary = new Set(tests.filter(isSecondary).map(testColumn));
  return all.filter((m) => !shown.some((x) => x.column === m.column) && !secondary.has(m.column) && comparesAcross(table, m.column) && isClear(overallQ(m.column)));
}

/** The board's measures and open tools, over its loaded tables (a hook: call once the tables are in). */
export function useBoardState(args: BoardTables): Board {
  const { run, tool, spec, table } = args;
  const gi = table.columns.indexOf(spec.groupColumn);
  const order = conditionOrder(run.config, gi < 0 ? [] : table.rows.map((r) => String(r[gi] ?? "")));
  const control = controlOf(run.config);
  const pseudo = countsTimePoints(run);
  const tests = readTests(args, order, control, pseudo);
  // a measure in µm² takes the tests the run made of its twin in pixels, when one pixel size makes them the same (`twinTests`)
  const testsHere = (column: string) => (testsOf(tests, column).length ? testsOf(tests, column) : twinTests(tests, table, column));
  // what a run of mixed units left out of its summaries, plots and tests, the interface leaves off the board (r19 N2)
  const left = measuresLeftOut(run.config);
  const all = chartableMetrics(tool, table).filter((m) => !left.has(m.column));
  const analysis = useAnalyses().data?.find((a) => a.id === tool);
  const { shown, toggle, reset, withAdded } = useChosenMetrics(tool, all, boardMetrics(tool, table.columns, run.config, analysis).filter((m) => !left.has(m.column)));
  const groupsOf = boardGroups(args, order, control, pseudo);
  const labelGroups = groupsOf(spec.labelColumn);
  // a measure the run neither tested nor measured in any sample is no result: off the board, the list and "Test" (r9 S10)
  const worth = (m: MetricSpec) => testsHere(m.column).length > 0 || groupsOf(m.column).some((g) => g.n > 0 || (g.censoredAbove ?? 0) > 0);
  const [pairs, setPairs] = useState<ReadonlyMap<string, Pair | null>>(new Map());
  // ?trend=1 (the palette's "Trend across conditions"), or ?tool=trend as every other tool is asked for (r12 ood L4),
  // opens it on every measure the run tested
  const [params] = useSearchParams();
  const [trend, setTrend] = useState<string | null>(() => (params.get("trend") || params.get("tool") === TREND_TOOL ? EVERY_MEASURE : null));
  // the measures the run tested pairwise, each over the samples the board draws
  // (none when time points were counted as samples: the omnibus test would treat them as independent too)
  const tested = pseudo ? [] : all.filter((m) => testsHere(m.column).length > 0).map((m) => ({ column: m.column, groups: groupsOf(m.column) }));
  const recorded = args.omnibusTable && !pseudo ? omnibusFromTable(args.omnibusTable) : null;
  // a twin's reason in words, as its pairs' (`sameValuesTest`): the run's own omnibus or one computed for an older run
  const omnibus = new Map([...useOmnibus(args.perSamplePath, tested, recorded)].map(([c, o]) => [c, { ...o, reason: reasonInWords(o.reason, c, tool) }] as const));
  const onBoard = withAdded(countedOffBoard(all, shown, tests, table, (c) => omnibus.get(c)?.q ?? null)).filter(worth);
  const { open, setOpen, figure, setFigure } = useAskedTool(onBoard, (c) => testsHere(c), (c) => omnibus.get(c)?.q ?? null);
  return {
    ...args,
    tests,
    order,
    control,
    stacks: stackPaths(run.config),
    all: all.filter(worth),
    shown: onBoard,
    toggle,
    resetMeasures: reset,
    familyOf: (column) => familyOf(tests, column),
    optedIn: new Set(optInColumns(table.columns, run.config, analysis?.optional_metrics)),
    testedNames: [...new Set(tests.filter((t) => t.p !== null && !isSecondary(t)).map((t) => contrastLabel(t, all)))],
    testedUnits: testedUnitsOf(tests, all),
    testsOf: (column) => testsHere(column),
    omnibusOf: (column) => omnibus.get(column),
    groupsOf,
    minN: labelGroups.length ? smallestN(labelGroups) : Infinity,
    open,
    setOpen,
    pairOf: (column) =>
      pairs.has(column)
        ? pairs.get(column)!
        : defaultPair(
            testsHere(column),
            groupsOf(column).map((g) => g.name),
            control,
            findingPair(groupsOf(column)),
          ),
    setPair: (column, pair) => setPairs((m) => new Map(m).set(column, pair)),
    figure,
    setFigure,
    trend,
    setTrend,
  };
}
