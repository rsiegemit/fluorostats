import { useState } from "react";
import clsx from "clsx";
import { Plus, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { IconButton } from "@/components";
import { scrollToTop } from "@/lib/scrollWithin";
import type { MetricSpec } from "../summaryModel";
import { effectText, gist, runReason, strongestMeasures } from "./findings";
import { SEPARATELY } from "@/lib/copy";
import { isSecondary } from "./words";
import { listNames } from "./conditionNames";
import { Link } from "react-router-dom";
import { trendTicked, useLastTrend } from "../BoardBar";
import { fmtWhen, resultsHref, runStart } from "@/features/jobs/jobModel";
import { compareDefaults } from "@/features/commands/trendDefaults";
import { TestSetup } from "./ResultPanel";
import { sameAsEarlier, testedAs } from "../SummaryTab";
import type { Board, PanelTool } from "./useBoard";
import { TOOLS } from "@/lib/tools";
import { columnMetric } from "@/lib/metrics";
import s from "./ResultList.module.css";
import { MeasureName, measureText, NoBreakRanges } from "./MeasureName";
import { panelId } from "./WidePanel";
import { oneSampleEach } from "./oneSample";
import { orderedSeries } from "@/lib/series";
import { primaryOnly } from "@/features/results/tableCells";

const OPEN_GIST: Record<PanelTool, string> = { compare: "Comparing conditions", plan: "Planning sample size" };


/** Scroll the board, and only the board (never the window), to a measure's panel. */
const reveal = (column: string) =>
  requestAnimationFrame(() => {
    const panel = document.getElementById(panelId(column));
    if (panel) scrollToTop(panel, !matchMedia("(prefers-reduced-motion: reduce)").matches);
  });

/**
 * The list's title: strongest first when the run tested something; else plain "Measures", with why nothing is
 * tested when the design itself rules it out (one condition, one sample in each).
 */
function listTitle(board: Pick<Board, "shown" | "testsOf" | "groupsOf" | "spec">): { title: string; note: string | null } {
  if (board.shown.some((m) => board.testsOf(m.column).some((t) => t.q !== null && !isSecondary(t)))) return { title: "Strongest first", note: null };
  const groups = board.groupsOf(board.spec.labelColumn);
  const note = groups.filter((g) => g.nPrimary > 0).length < 2 ? "One condition: no tests" : oneSampleEach(groups) ? "One sample per condition: no tests" : null;
  return { title: "Measures", note };
}

/**
 * The measures on the board the run did not test that a side test can compare (two or more conditions with two
 * samples), less any with the very values of a measure above it, which the list shows as "Same as": the count on
 * "Test the 2 untested" is the rows it tests. An angle is never one: the run leaves it untested on purpose (`circular`).
 */
const testableUntested = (board: Pick<Board, "shown" | "testsOf" | "testedNames" | "groupsOf" | "table">) => {
  const same = sameAsEarlier(primaryOnly(board.table), board.shown);
  return board.shown.filter((m) => !same.has(m.column) && !m.circular && board.testsOf(m.column).length === 0 && !board.testedNames.includes(m.label) && board.groupsOf(m.column).filter((g) => g.n >= 2).length >= 2);
};

/** Whether the run tested a measure: a pair's test or its test across all conditions has a q. */
const testedHere = (board: Pick<Board, "testsOf" | "omnibusOf">, column: string) => board.testsOf(column).some((t) => t.q !== null) || (board.omnibusOf(column)?.q ?? null) !== null;

/** Whether every test the run made of a measure is in a family of its own, apart from the main measures. */
const separately = (board: Pick<Board, "testsOf">, column: string) => {
  const ran = board.testsOf(column).filter((t) => t.q !== null);
  return ran.length > 0 && ran.every(isSecondary);
};

/**
 * "Tested in px": a measure with no test of its own whose name the run tested in other units (a cluster area shown in µm²,
 * tested in px), listed with the tested ones so that "Test the N untested" counts the rows under "Not tested"; null otherwise.
 */
export function testedElsewhere(board: Pick<Board, "testsOf" | "testedNames" | "testedUnits">, m: MetricSpec): string | null {
  if (board.testsOf(m.column).length > 0 || !board.testedNames.includes(m.label)) return null;
  const unit = board.testedUnits.get(m.label);
  return unit ? `Tested in ${unit}` : "Tested in other units";
}

/** The results on the board, each with its gist; the measures recorded but not on it fold below. */
export function ResultList({ board, onShow }: { board: Board; onShow: () => void }) {
  const { title, note } = listTitle(board);
  const ordered = strongestMeasures(board.shown, board.testsOf, (c) => board.omnibusOf(c)?.q ?? null);
  // a measure with the very value of one above it in every sample (objects counted = separate pieces) takes that one's verdict
  // by column: the board's usual measures are other objects than the same measures in `all`
  // never a check of the image or the fit (depth imaged, fit quality), as the catalog says (`check`, `bookkeeping`): those are no measure of the sample
  const measure = (column: string) => { const { check, bookkeeping } = columnMetric(column, board.tool).info; return !check && !bookkeeping; };
  const rest = board.all.filter((m) => !board.shown.some((x) => x.column === m.column) && measure(m.column));
  // those below the board too, so a measure folded under "N more measures" says it is the same as one above (r15 correctness N4)
  const same = sameAsEarlier(primaryOnly(board.table), [...ordered, ...rest], testedAs(board));
  const go = (column: string) => {
    onShow();
    reveal(column);
  };
  // under "Strongest first" only what was tested; the rest under their own heading, never ranked with them (r10 cells U-h)
  const ranked = title === "Strongest first";
  // a twin of a measure above ("Same as …") sits with it: ranked only when that one was tested (r14 ood L21)
  const twinTested = (m: MetricSpec) => { const twin = same.get(m.column); return !!twin && (testedHere(board, twin.column) || testedElsewhere(board, twin) !== null); };
  const tested = ranked ? ordered.filter((m) => testedHere(board, m.column) || twinTested(m) || testedElsewhere(board, m) !== null) : ordered;
  // a measure tested only in its own family (switched on, or secondary by the analysis) is never ranked with the main ones (lead decision 1)
  const separate = ranked ? tested.filter((m) => separately(board, m.column)) : [];
  const first = tested.filter((m) => !separate.includes(m));
  const untested = ranked ? ordered.filter((m) => !tested.includes(m)) : [];
  // the list's note says why nothing is tested (one condition, one sample in each): no row says "Not tested" again (design r3 R3-5)
  const item = (m: MetricSpec) => <ShownItem key={m.column} board={board} metric={m} sameAs={same.get(m.column)} apart={untested.includes(m) || note !== null} underSeparate={separate.includes(m)} onGo={() => go(m.column)} />;
  return (
    <nav className={s.nav} aria-label="Results">
      <p className={s.order}>{title}</p>
      {note && <p className={s.note}>{note}</p>}
      <ul className={s.list}>{first.map(item)}</ul>
      {separate.length > 0 && (
        <>
          <p className={s.order}>Tested separately</p>
          <ul className={s.list} aria-label="Tested separately">
            {separate.map(item)}
          </ul>
        </>
      )}
      {untested.length > 0 && (
        <>
          {/* why, once for every row under it (its panels' footers no longer repeat it: aes N3) */}
          <p className={s.order} title={board.testedNames.length ? `Not one of the main measures this run compares conditions on (${board.testedNames.join(", ")})` : undefined}>
            Not tested
          </p>
          <ul className={s.list} aria-label="Not tested">
            {untested.map(item)}
          </ul>
        </>
      )}
      <TestUntested board={board} listed={untested.length} />
      <MoreMeasures board={board} rest={rest} same={same} onGo={go} />
    </nav>
  );
}

/** The measures recorded but not on the board, folded under "N more measures": each one added with a click. */
function MoreMeasures({ board, rest, same, onGo: go }: { board: Board; rest: MetricSpec[]; same: ReadonlyMap<string, MetricSpec>; onGo: (column: string) => void }) {
  const [more, setMore] = useState(false);
  return (
    <>
      {rest.length > 0 && (
        <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Fewer measures" : `${rest.length} more measure${rest.length === 1 ? "" : "s"}`}
        </button>
      )}
      {more && (
        <ul className={s.list} aria-label="Measures to add">
          {rest.map((m) => {
            const twin = same.get(m.column);
            return (
              <li key={m.column} className={s.item}>
                <button
                  type="button"
                  data-go
                  className={s.row}
                  title={m.help || undefined}
                  aria-label={twin ? `${measureText(m)} Same as ${twin.label}` : measureText(m)}
                  onClick={() => {
                    board.toggle(m.column, true);
                    go(m.column);
                  }}
                >
                  <MeasureName metric={m} className={s.name} unitClass={s.unit} />
                  {twin && <> <span className={s.gist}>Same as {twin.label}</span></>}
                </button>
                <Plus {...ICON} className={s.plus} aria-hidden="true" />
              </li>
            );
          })}
          <li>
            <button type="button" className={s.reset} onClick={board.resetMeasures}>
              Usual measures
            </button>
          </li>
        </ul>
      )}
    </>
  );
}

/**
 * One way to test the measures on the board the run did not, as a test of their own after the run: a trend across the
 * conditions when they may form an ordered series (a dose or time course, as the board's bar offers), else Compare groups.
 */
function TestUntested({ board, listed }: { board: Board; listed: number }) {
  const [testing, setTesting] = useState(false);
  const testable = testableUntested(board);
  const trend = orderedSeries(board.groupsOf(board.spec.labelColumn).map((g) => g.name), board.control) !== null;
  // a trend's dialog opens with the measures it ticks (`trendTicked`: never a full depth over stacks of different
  // depths), and the label counts those (r13 corr L3); Compare's never a full depth over stacks of different depths either (r14 walk-6 N3)
  const ticked = trend ? trendTicked(testable.map((m) => m.column), board.table) : compareDefaults(testable.map((m) => m.column), board.table);
  // once its trend ran, the list leads to it as the bar does, testing again the quieter offer (r15 walk-6 N1)
  const last = useLastTrend(board.run.path, trend && testable.length ? ticked : null);
  if (!testable.length) return null;
  const what = trend ? "a trend in " : "";
  const chosen = testable.filter((m) => ticked.includes(m.column));
  // fewer testable than listed under Not tested (a censored λ), or than untested when the run tested none (a full depth
  // left unticked): said so, never "the 3 untested" under 4 (L16, L19, L23, r13 paper N3)
  const untested = Math.max(listed, testable.length);
  const these = chosen.length === 1 ? chosen[0]!.label : chosen.length < untested ? (trend ? `the ${chosen.length} of the ${untested} untested` : `the ${chosen.length} that can be tested`) :`the ${chosen.length} untested`;
  // the untested said so ("Test a trend in the 2 untested"), never worded as the header's trend in the measures the run
  // compared, which ticks others (r14 paper T2); which measures, in its tooltip (r13 aes X8)
  const label = `Test ${what}${these}`;
  const which = !trend || chosen.length < 2 ? "" : chosen.length < untested ? ` (the ${chosen.length} of the ${untested} untested that can be compared)` : ` (the ${chosen.length} the run did not test)`;
  return (
    <>
      {last && (
        <Link className={s.more} to={resultsHref(last.id)}>
          {`See the trend tested ${fmtWhen(runStart(last))}`}
        </Link>
      )}
      <button
        type="button"
        className={s.more}
        title={`${trend ? "Test a trend across the ordered conditions in" : `${TOOLS.compare.name} on`} these measures${which}, as a test of their own after the run: its q is corrected across them only`}
        onClick={() => setTesting(true)}
      >
        <NoBreakRanges text={last ? "Test again" : label} />
      </button>
      {testing && <TestSetup board={board} metrics={testable.map((m) => m.column)} trend={trend} onClose={() => setTesting(false)} />}
    </>
  );
}

function ShownItem({ board, metric: m, sameAs, apart = false, underSeparate = false, onGo }: { board: Board; metric: MetricSpec; sameAs?: MetricSpec; apart?: boolean; underSeparate?: boolean; onGo: () => void }) {
  // One tool is in progress at a time in the index: the figure sheet, while it is up, over a tool opened on a panel.
  const making = board.figure === m.column;
  const open = !board.figure && board.open?.column === m.column ? board.open.tool : null;
  const tests = board.testsOf(m.column);
  const groups = board.groupsOf(m.column);
  const effect = effectText(tests, groups);
  // the conditions by what tells them apart (`listNames`), as the cards' sentences name them (r14 desktop L3)
  const short = listNames(groups.map((g) => g.name));
  const named = groups.map((g, i) => ({ ...g, name: short[i]! }));
  const said = open ? OPEN_GIST[open] : making ? "Making a figure" : sameAs ? `Same as ${sameAs.label}` : (testedElsewhere(board, m) ?? gist(named, tests, board.omnibusOf(m.column)?.q ?? null));
  // under the "Not tested" heading a row says only what the heading does not: the run's own reason, when it gave one in words (r38 synthetic F2)
  const why = said === "Not tested" ? runReason(tests) : null;
  const plain = why ? (apart ? why : `Not tested: ${why}`) : apart && said === "Not tested" ? "" : said;
  // a measure switched on for the run, tested in its own family, says so as its panel does (correctness L4), unless its heading does
  const words = plain && !open && !making && !underSeparate && tests.some((t) => t.q !== null && isSecondary(t)) ? `${plain} · ${SEPARATELY}` : plain;
  // one line each: the effect in words is the row's tooltip, its description to a screen reader, never in its name, which says what the
  // screen shows (desktop r46 AX-6)
  const more = !open && !making && effect ? ` · ${effect}` : "";
  return (
    <li className={s.item}>
      <button type="button" data-go className={clsx(s.row, (open || making) && s.on)} aria-current={open || making ? "true" : undefined} aria-label={`${measureText(m)} ${words}`.trim()} title={more ? `${words}${more}` : undefined} onClick={onGo}>
        <MeasureName metric={m} className={s.name} unitClass={s.unit} />
        {/* a space between the two as the label has it (the grid lays it out as nothing): without it the visible words run
            together ("mm³No clear difference") and an engine matching the label to them finds a mismatch (WCAG 2.5.3) */}
        {words ? " " : null}
        <span className={s.gist} title={!more && why ? words : undefined}>
          {words}
        </span>
      </button>
      <span className={s.remove}>
        <IconButton size="sm" label={`Take ${m.label} off the board`} icon={<X {...ICON} />} onClick={() => board.toggle(m.column, false)} />
      </span>
    </li>
  );
}
