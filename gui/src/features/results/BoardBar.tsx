import { useState } from "react";
import { Link } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import type { Job } from "@/api/types";
import { dirname } from "@/lib/format";
import { fmtWhen, resultsHref, runStart } from "@/features/jobs/jobModel";
import { Button } from "@/components";
import { orderedSeries } from "@/features/commands/commandModel";
import { outsideTestsText, runCaveatParts } from "./board/findings";
import type { MetricSpec } from "./summaryModel";
import { TestSetup } from "./board/ResultPanel";
import { EVERY_MEASURE, trendMetrics, type Board } from "./board/useBoard";
import s from "./SummaryTab.module.css";

/** An ordered series longer than this is said by its ends ("Group 01 → … → Group 12"), the whole on hover. */
const SERIES_SHOWN = 4;

/** "4 h → 12 h → 24 h", or for a long series its first and last with the count between. */
export function seriesText(series: readonly string[]): string {
  if (series.length <= SERIES_SHOWN) return series.join(" → ");
  return `${series[0]} → … → ${series[series.length - 1]} (${series.length} conditions)`;
}

/**
 * The board's one header line, over its panels: the run's caveat (its reason on request),
 * the ordered series with its trend test, and the key to the hollow dot every chart below
 * may draw. Said once here, never under each chart.
 */
export function BoardBar({ board }: { board: Board }) {
  const [why, setWhy] = useState(false);
  const caveat = board.shown.length > 0 ? runCaveatParts(board.tests) : null;
  const series = orderedSeries(
    board.groupsOf(board.spec.labelColumn).map((g) => g.name),
    board.control,
  );
  const metrics = trendMetrics(board.shown, (c) => board.testsOf(c).length > 0);
  const last = useLastTrend(board.run.path);
  const trend = series && metrics.length > 0 && !board.trend;
  const keyed = board.shown.some((m) =>
    board.groupsOf(m.column).some((g) => g.nAux > 0),
  );
  const outside = outsideTests(board);
  if (!caveat && !trend && !keyed && !outside) return null;
  return (
    <div className={s.bar}>
      {(caveat || trend || keyed) && (
        <div className={s.barLine}>
          {caveat && (
            <span className={s.barItem}>
              {caveat.head}
              {caveat.why && (
                <button
                  type="button"
                  className={s.barLink}
                  aria-expanded={why}
                  onClick={() => setWhy(!why)}
                >
                  {why ? "Less" : "Why"}
                </button>
              )}
            </span>
          )}
          {trend && series && (
            <span className={s.barItem} title={series.join(" → ")}>
              <span>May form an ordered series: {seriesText(series)}</span>
              <Button size="sm" onClick={() => board.setTrend(EVERY_MEASURE)}>
                {metrics.length > 1
                  ? `Test a trend in all ${metrics.length} measures`
                  : "Test a trend"}
              </Button>
              {last && (
                <Link
                  to={resultsHref(last.id)}
                >{`See the trend tested ${fmtWhen(runStart(last))}`}</Link>
              )}
            </span>
          )}
          {keyed && (
            <span className={s.barKey}>
              <span className={s.hollow} aria-hidden="true">
                ○
              </span>
              Extra field: drawn, not in the means or tests
            </span>
          )}
        </div>
      )}
      {caveat && why && <p className={s.barWhy}>{caveat.why}</p>}
      {outside && <OutsideTests board={board} {...outside} />}
    </div>
  );
}

/** The measures on the board the run did not test (switched on, or added), in one line, and those of them a test can compare; null when every one is tested. */
function outsideTests(board: Board) {
  const untested = board.shown.filter(
    (m) => !board.testsOf(m.column).some((t) => t.p !== null),
  );
  const text = outsideTestsText(
    untested.map((m) => m.label),
    board.testedNames,
  );
  return text
    ? {
        text,
        testable: untested.filter(
          (m) => board.groupsOf(m.column).filter((g) => g.n >= 2).length >= 2,
        ),
      }
    : null;
}

/** Said once over the board, never on each panel: the measures outside the run's tests, with one way to test them. */
function OutsideTests({
  board,
  text,
  testable,
}: {
  board: Board;
  text: string;
  testable: MetricSpec[];
}) {
  const [testing, setTesting] = useState(false);
  return (
    <div className={s.barLine}>
      <span className={s.barItem}>
        <span>{text}</span>
        {testable.length > 0 && (
          <Button
            size="sm"
            onClick={() => setTesting(true)}
            title="Compare groups on these measures, as a test of their own after the run: its q is corrected across them only"
          >
            {testable.length === 1
              ? `Test ${testable[0]!.label}`
              : `Test these ${testable.length}`}
          </Button>
        )}
      </span>
      {testing && (
        <TestSetup
          board={board}
          metrics={testable.map((m) => m.column)}
          onClose={() => setTesting(false)}
        />
      )}
    </div>
  );
}

/** The newest finished trend test run on one of this run's tables (a side run written beside it), or null. */
function useLastTrend(path: string): Job | null {
  const jobs = useJobs().data ?? [];
  const trends = jobs.filter(
    (j) =>
      j.kind === "stats" &&
      j.status === "succeeded" &&
      j.label.startsWith("Trend") &&
      !!j.source &&
      dirname(j.source) === path,
  );
  return trends.reduce<Job | null>(
    (a, j) => (!a || runStart(j) > runStart(a) ? j : a),
    null,
  );
}
