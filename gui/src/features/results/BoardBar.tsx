import { useState } from "react";
import { Link } from "react-router-dom";
import { useJobs, useRuns } from "@/api/hooks";
import type { Job } from "@/api/types";
import { dirname } from "@/lib/format";
import { fmtWhen, resultsHref, runStart } from "@/features/jobs/jobModel";
import { Button } from "@/components";
import { trendDefaults } from "@/features/commands/trendDefaults";
import { TOOLS } from "@/lib/tools";
import { comparesAcross, headlineTests, runCaveatParts, testColumn } from "./board/findings";
import { isSecondary } from "./board/words";
import { EXTRA_KEY } from "./board/chartMarks";
import { countCaption } from "./board/labelLayout";
import { oneSampleRun } from "./board/oneSample";

/** A key's words as they open a line. */
const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
import { EVERY_MEASURE, trendMetrics, type Board } from "./board/useBoard";
import s from "./SummaryTab.module.css";
import { orderedSeries } from "@/lib/series";

/**
 * The count every panel's chart would say under its names, when it is one plain count for the whole board ("2 samples
 * in each condition"): said once in the board's bar instead of under every panel (r12 aes N11); null when the panels'
 * counts differ or say more (a missing value, an extra field), or when the rows are time points of files, not samples
 * (each panel then says "N time points of M files": r13 corr R3).
 */
export function sameCountText(board: Pick<Board, "shown" | "groupsOf">): string | null {
  if (board.shown.some((m) => board.groupsOf(m.column).some((g) => g.files !== undefined))) return null;
  const said = new Set(board.shown.map((m) => countCaption(board.groupsOf(m.column), m.missingWhy)));
  const [only] = [...said];
  return board.shown.length > 1 && said.size === 1 && only && /^\d+ samples?( in each condition)?$/.test(only) ? only : null;
}

/** An ordered series longer than this is said by its ends ("Group 01 → … → Group 12"), the whole on hover. */
const SERIES_SHOWN = 4;

/** "4 h → 12 h → 24 h", or for a long series its first and last with the count between. */
function seriesText(series: readonly string[]): string {
  if (series.length <= SERIES_SHOWN) return series.join(" → ");
  return `${series[0]} → … → ${series[series.length - 1]} (${series.length} conditions)`;
}

/**
 * The trend button's words: the count of measures the trend dialog will tick (`trendTicked`), in one label wherever a
 * trend is offered (aes N15), and the tool's one name for a single measure.
 */
export function trendButtonText(ticked: number, compared = false): string {
  if (ticked <= 1) return TOOLS.trend.name;
  // the measures the run compared said so, apart from the results list's trend in the untested (r14 paper T2)
  return `${TOOLS.trend.name} in ${compared ? `the ${ticked} compared measures` : `${ticked} measures`}`;
}

/**
 * The measures a trend of the board starts ticked on: the dialog's defaults (`trendDefaults`), less a full-depth window
 * over stacks of different depths, whose values do not compare (lead decision 3); all of them when that leaves none.
 */
export function trendTicked(metrics: readonly string[], table: Board["table"]): string[] {
  const ticked = trendDefaults(metrics, table);
  const alike = ticked.filter((c) => comparesAcross(table, c));
  return alike.length ? alike : ticked;
}

/**
 * The run's caveat over its panels, or null: no difference in the run is clear (each panel's lead then leaves
 * "not clear" to it), and why few samples keep q up.
 */
export function boardCaveat(board: Pick<Board, "all" | "shown" | "table" | "tests" | "omnibusOf">) {
  // the test across all conditions of each measure the run tested: the caveat never says "every q ≥ 0.05" beside a clear one
  // a full-depth window over stacks of different depths does not compare between them: never the run's headline
  // a measure switched on for the run is tested in a family of its own: never counted in the headline (lead decision 1)
  const main = headlineTests(board.tests, board.table).filter((t) => !isSecondary(t));
  const secondary = new Set(board.tests.filter(isSecondary).map(testColumn));
  const overall = board.all.filter((m) => comparesAcross(board.table, m.column) && !secondary.has(m.column)).map((m) => {
    const o = board.omnibusOf(m.column);
    return { label: m.label, column: m.column, q: o?.q ?? null, bound: !!o?.p_bound };
  });
  return board.shown.length > 0 ? runCaveatParts(main, overall) : null;
}

/**
 * The board's one header line, over its panels: the run's caveat (its reason on request),
 * the ordered series with its trend test, the key to the hollow dot every chart below
 * may draw. Said once here, never under each chart; that a full-depth window spans stacks of different depths is the
 * run's warning beside the board, said once on the screen (r13 aes X3).
 */
export function BoardBar({ board }: { board: Board }) {
  const [why, setWhy] = useState(false);
  const caveat = boardCaveat(board);
  const series = orderedSeries(
    board.groupsOf(board.spec.labelColumn).map((g) => g.name),
    board.control,
  );
  const metrics = trendMetrics(board.shown, (c) => board.testsOf(c).length > 0, board.optedIn, (c) => board.testsOf(c).some(isSecondary));
  const ticked = trendTicked(metrics, board.table);
  const last = useLastTrend(board.run.path, ticked);
  const trend = series && metrics.length > 0 && !board.trend;
  const keyed = board.shown.some((m) => board.groupsOf(m.column).some((g) => g.nAux > 0));
  // one sample each: the values table says so, never a "1 sample" band above it (design r5 R4-2)
  const counted = oneSampleRun(board.groupsOf(board.spec.labelColumn)) ? null : sameCountText(board);
  if (!caveat && !trend && !keyed && !counted) return null;
  return (
    <div className={s.bar}>
      {/* the verdict as a sentence, "Why" running on after it, never alone on a line; then the samples' count and the
          hollow dot's key; then the ordered series with its trend test, each on its own line (r13 aes X11) */}
      {caveat && (
        <p className={s.barText}>
          {caveat.head}
          {caveat.why && (
            <>
              {" "}
              <button type="button" className={s.barLink} aria-expanded={why} onClick={() => setWhy(!why)}>
                {why ? "Less" : "Why"}
              </button>
            </>
          )}
        </p>
      )}
      {caveat && why && <p className={s.barWhy}>{caveat.why}</p>}
      {(counted || keyed) && (
        <div className={s.barLine}>
          {counted && <span className={s.barItem}>{capitalFirst(counted)}</span>}
          {keyed && (
            <span className={s.barKey}>
              <span className={s.hollow} aria-hidden="true">
                ○
              </span>
              {capitalFirst(EXTRA_KEY)}
            </span>
          )}
        </div>
      )}
      {trend && series && (
        <div className={s.barLine}>
          <span className={s.barItem} title={series.join(" → ")}>
            <span>May form an ordered series: {seriesText(series)}</span>
            {/* once tested, the board leads to that trend run; testing again is the quieter offer */}
            {last && <Link to={resultsHref(last.id)}>{`See the trend tested ${fmtWhen(runStart(last))}`}</Link>}
            <Button size="sm" variant={last ? "quiet" : undefined} onClick={() => board.setTrend(EVERY_MEASURE)}>
              {last ? "Test again" : trendButtonText(ticked.length, ticked.every((c) => board.testsOf(c).length > 0))}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}

/** Whether a trend run tested `ticked`, by the measures its record names (`metrics`; none named tests every one). */
export function testedMeasures(config: Record<string, unknown> | null | undefined, ticked: readonly string[]): boolean {
  const metrics = Array.isArray(config?.metrics) ? config.metrics.filter((m): m is string => typeof m === "string") : null;
  if (!metrics) return false;
  return metrics.length === 0 || (metrics.length === ticked.length && ticked.every((m) => metrics.includes(m)));
}

/** The newest finished trend test run on one of this run's tables (a side run written beside it) that tested the very
    measures the board's offer ticks (`ticked`), or null: a trend of other measures (the results list's, of the untested)
    is never the one this offer has tested (r14 paper T2). The results list's offer asks the same of its own (r15
    walk-6 N1); `ticked` null: none asked. */
export function useLastTrend(path: string, ticked: readonly string[] | null): Job | null {
  const jobs = useJobs().data ?? [];
  const trends = jobs
    .filter((j) => ticked !== null && j.kind === "stats" && j.status === "succeeded" && j.label.startsWith("Trend") && !!j.source && dirname(j.source) === path)
    .sort((a, b) => runStart(b) - runStart(a));
  const records = useRuns(trends.map((j) => j.output_dir));
  return trends.find((_, i) => testedMeasures(records[i]?.config, ticked ?? [])) ?? null;
}
