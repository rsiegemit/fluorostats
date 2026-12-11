import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAnalyses, useTable } from "@/api/hooks";
import { summarySpec } from "@/lib/analyses";
import { metricInfo } from "@/lib/metrics";
import type { AnalysisId, Run, Table } from "@/api/types";
import { boardMetrics, chartableMetrics, contrastLabel, fileNamed, orientContrasts, parseContrasts, smallestN, stripGroups, type Contrast, type MetricSpec, type StripGroup, type SummarySpec } from "../summaryModel";
import { conditionOrder, controlColor, controlOf, stackPaths } from "./runFacts";
import { useChosenMetrics } from "./useChosenMetrics";
import { defaultPair, type Pair } from "./compare";
import { familyOf, testsOf, type TestFamily } from "./words";
import { filesPerCondition, pseudoReplicated } from "./findings";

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
  /** The names of the measures the run tested, for a panel that has no test. */
  testedNames: string[];
  /** The unit each tested measure's name was tested in ("Mean cluster area" → "px"), for a measure shown in another. */
  testedUnits: Map<string, string>;
  testsOf: (column: string) => Contrast[];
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
 * The measures a trend of the whole board tests: every one on it, those the run tested first. A measure the
 * user put on the board (an opt-in one such as the signal left at a depth) is in the trend, never left out.
 */
export function trendMetrics(shown: readonly MetricSpec[], tested: (column: string) => boolean): string[] {
  return [...shown.filter((m) => tested(m.column)), ...shown.filter((m) => !tested(m.column))].map((m) => m.column);
}

export type BoardState = { status: "none" } | { status: "loading" } | { status: "error"; message: string; file: string } | { status: "ready"; args: BoardTables };

/** The board of a finished analysis run: loads its per-sample table and tests. */
export function useBoard(run: Run, tool: AnalysisId | null): BoardState {
  const catalog = useAnalyses();
  const spec = tool ? summarySpec(tool, catalog.data) : null;
  const perSample = spec ? fileNamed(run.files, spec.perSample) : null;
  const contrastsFile = spec ? fileNamed(run.files, spec.comparisons) : null;
  const table = useTable(perSample?.path ?? null);
  const contrasts = useTable(contrastsFile?.path ?? null);
  if (tool && catalog.isPending) return { status: "loading" };
  if (!tool || !spec || !perSample) return { status: "none" };
  if (table.isPending || (contrastsFile && contrasts.isPending)) return { status: "loading" };
  if (table.isError) return { status: "error", message: table.error.message, file: spec.perSample };
  const tests = contrasts.data ? parseContrasts(contrasts.data) : [];
  return { status: "ready", args: { run, tool, spec, table: table.data, perSamplePath: perSample.path, tests } };
}

/** The loaded tables a board is built over. */
export type BoardTables = Pick<Board, "run" | "tool" | "spec" | "table" | "perSamplePath" | "tests">;

/** The board's measures and open tools, over its loaded tables (a hook: call once the tables are in). */
export function useBoardState(args: BoardTables): Board {
  const { run, tool, spec, table } = args;
  const gi = table.columns.indexOf(spec.groupColumn);
  const order = conditionOrder(
    run.config,
    gi < 0 ? [] : table.rows.map((r) => String(r[gi] ?? "")),
  );
  const control = controlOf(run.config);
  // every view reads a test treated against control; a run that counted time points as samples has none to read
  const oriented = orientContrasts(args.tests, order, control);
  const pseudo = Array.isArray(run.config?.notes) && run.config.notes.some((n) => (n as { code?: unknown } | null)?.code === "time_points_as_samples");
  const tests = pseudo ? pseudoReplicated(oriented, filesPerCondition(table, spec.groupColumn, spec.labelColumn)) : oriented;
  const all = chartableMetrics(tool, table);
  const optional = useAnalyses().data?.find((a) => a.id === tool)?.optional_metrics;
  const { shown, choose, toggle } = useChosenMetrics(tool, all, boardMetrics(tool, table.columns, run.config, optional));
  const [open, setOpen] = useState<OpenTool | null>(null);
  const [pairs, setPairs] = useState<ReadonlyMap<string, Pair | null>>(new Map());
  const [figure, setFigure] = useState<string | null>(null);
  // ?trend=1 (the palette's "Trend across conditions") opens it on every measure the run tested
  const [params] = useSearchParams();
  const [trend, setTrend] = useState<string | null>(() => (params.get("trend") ? EVERY_MEASURE : null));
  const recolour = controlColor(run.config);
  const groupsOf = (column: string) => stripGroups(table, spec, column, order, control).map((g) => (recolour && g.name === control ? { ...g, color: recolour } : g));
  const labelGroups = groupsOf(spec.labelColumn);
  return {
    ...args,
    tests,
    order,
    control,
    stacks: stackPaths(run.config),
    all,
    shown,
    toggle,
    resetMeasures: () => choose(null),
    familyOf: (column) => familyOf(tests, column),
    testedNames: [...new Set(tests.filter((t) => t.p !== null).map((t) => contrastLabel(t, all)))],
    testedUnits: new Map(tests.filter((t) => t.p !== null).flatMap((t) => {
      const unit = all.find((m) => m.column === t.metric)?.unit ?? metricInfo(t.metric).unit;
      return unit ? [[contrastLabel(t, all), unit] as const] : [];
    })),
    testsOf: (column) => testsOf(tests, column),
    groupsOf,
    minN: labelGroups.length ? smallestN(labelGroups) : Infinity,
    open,
    setOpen,
    pairOf: (column) =>
      pairs.has(column)
        ? pairs.get(column)!
        : defaultPair(
            testsOf(tests, column),
            groupsOf(column).map((g) => g.name),
            control,
          ),
    setPair: (column, pair) => setPairs((m) => new Map(m).set(column, pair)),
    figure,
    setFigure,
    trend,
    setTrend,
  };
}
