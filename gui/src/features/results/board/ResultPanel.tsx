import { useEffect, useId, useRef, useState } from "react";
import clsx from "clsx";
import { MoreHorizontal } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { ActionMenu, type ActionItem } from "@/components";
import { useAnalyses } from "@/api/hooks";
import { ANGLE_NOT_RANKED } from "@/lib/metrics";
import { downloadBlob } from "@/lib/download";
import { chartFileName } from "@/lib/chartExport";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import type { Board, PanelTool } from "./useBoard";
import { EQUAL_DEPTH_PAIRS, captionLine, findingLead, findingSentence, leadHasQ, longNames, mixedDepthNote, runReason, saysNotMain } from "./findings";
import { omnibusHow, omnibusText } from "./omnibus";
import { omnibusMinGroups } from "@/lib/omnibusMin";
import { boardCaveat, sameCountText } from "../BoardBar";
import { COUNTS_SAID, JournalDots } from "./JournalDots";
import { RoseOnly, type AngleGroup } from "../RoseChart";
import { ComparePanel } from "./ComparePanel";
import { PlanPanel } from "./PlanPanel";
import { PanelHead } from "./MeasureName";
import { atStyle, panelId, useOpenInExplore, type PanelContext } from "./WidePanel";
import { SamplesTable, samplesCsv } from "./SamplesTable";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { trendMinGroups } from "@/lib/trendMin";
import { PANEL_CHART_H, TOOLS } from "@/lib/tools";
import { parentRunOf, stackKey } from "./runFacts";
import { isSecondary } from "./words";
import { listedAs } from "./conditionNames";
import { oneSampleEach } from "./oneSample";
import { inRun, useRunSaveName } from "../runSaveName";
import s from "./Board.module.css";

/** Each condition's primary samples as angles, for the rose. */
const angleGroups = (groups: StripGroup[]): AngleGroup[] =>
  groups.map((g) => ({ name: g.name, series: g.series, color: g.color, values: g.points.filter((p) => !p.aux).map((p) => p.value) }));

interface ActionsProps {
  metric: MetricSpec;
  groups: StripGroup[];
  open: PanelTool | null;
  /** Compare and Plan are offered only for a measure the run tested. */
  tested: boolean;
  /** Test a measure the run did not (absent when tested, or with too few samples to compare). */
  onTest?: () => void;
  samples: boolean;
  onTool: (t: PanelTool) => void;
  onFigure: () => void;
  /** Set up a trend across the conditions; absent with fewer than three that have a value. */
  onTrend?: () => void;
  /** Set up the agreement of this measure with another; absent when the run has no other. */
  onAgree?: () => void;
  onSamples: () => void;
}

/**
 * The panel's actions at the right of its head, as a results sheet keeps them: the one used
 * most (Compare, or Test for a measure the run did not test) as a word, every other in one
 * "⋯" menu. Both stay in place, quiet until the panel is hovered or focused.
 */
function PanelActions({ metric, groups, open, tested, onTest, samples, onTool, onFigure, onTrend, onAgree, onSamples }: ActionsProps) {
  const runName = useRunSaveName();
  const lead = tested ? { tool: TOOLS.compare, on: open === "compare", run: () => onTool("compare") } : onTest ? { tool: TOOLS.test, on: false, run: onTest } : null;
  const items: ActionItem[] = [
    ...(tested ? [{ key: "plan", label: TOOLS.plan.name, checked: open === "plan", onSelect: () => onTool("plan") }] : []),
    { key: "figure", label: `${TOOLS.figure.name}…`, onSelect: onFigure },
    ...(onTrend ? [{ key: "trend", label: `${TOOLS.trend.name}…`, onSelect: onTrend, group: true }] : []),
    ...(onAgree ? [{ key: "agree", label: `${TOOLS.agreement.name}…`, onSelect: onAgree, group: !onTrend }] : []),
    { key: "samples", label: "Show samples", checked: samples, onSelect: onSamples, group: true },
    {
      key: "csv",
      label: "Download values as CSV",
      onSelect: () => void downloadBlob(new Blob([samplesCsv(metric, groups)], { type: "text/csv" }), `${chartFileName(inRun(runName, metric.label))}.csv`),
    },
  ];
  return (
    <div className={s.actions} role="group" aria-label={`What to do with ${metric.label}`}>
      {lead && (
        // named with its measure: the board holds one Compare, or Test, per panel (r9 a11y B7, r13 walk-6 L17)
        <button type="button" data-lead="" className={clsx(s.action, lead.on && s.actionOn)} aria-pressed={lead.on} aria-label={tested ? `${lead.tool.name} on ${metric.label}` : lead.tool.name.replace("this measure", metric.label)} title={lead.tool.name} onClick={lead.run}>
          {lead.tool.word}
        </button>
      )}
      <ActionMenu label={`More for ${metric.label}`} icon={<MoreHorizontal {...ICON_LG} />} items={items} />
    </div>
  );
}

/**
 * The board's measures the run tested in a family of their own (a secondary measure, one switched on for the run): a test
 * or trend of them on its table corrects them apart too, so the main measures' q stay the run's (r13 walk-1 M-c).
 */
export function apart(board: Pick<Board, "all" | "testsOf">): { secondary?: string[] } {
  const own = board.all.filter((m) => board.testsOf(m.column).some(isSecondary)).map((m) => m.column);
  return own.length ? { secondary: own } : {};
}

/** A trend of one measure across the conditions: Compare groups with its trend test, set up on this run's per-sample table. */
export function TrendSetup({ board, metrics }: { board: Board; metrics: readonly string[] }) {
  return (
    <CommandDialog
      command="stats"
      input={board.perSamplePath}
      run={parentRunOf(board.run)}
      given={{ group: board.spec.groupColumn, metrics: [...metrics], analyses: ["trend"], ...apart(board) }}
      onClose={() => board.setTrend(null)}
    />
  );
}

/** A test of measures the run did not test: Compare groups on this run's per-sample table, the measures chosen; their trend across the conditions when `trend`. */
export function TestSetup({ board, metrics, trend = false, onClose }: { board: Board; metrics: readonly string[]; trend?: boolean; onClose: () => void }) {
  return (
    <CommandDialog
      command="stats"
      input={board.perSamplePath}
      run={parentRunOf(board.run)}
      given={{ group: board.spec.groupColumn, metrics: [...metrics], ...(trend && { analyses: ["trend"] }), ...apart(board) }}
      onClose={onClose}
    />
  );
}

/** The agreement of this measure with another the run measured on the same samples: the second is the user's to choose. */
function AgreementSetup({ board, metric, onClose }: { board: Board; metric: MetricSpec; onClose: () => void }) {
  return <CommandDialog command="agreement" input={board.perSamplePath} run={parentRunOf(board.run)} given={{ method_a: metric.column }} onClose={onClose} />;
}

/** A tool closed on this panel (Esc or Close) hands focus back to the button that opens it, never to the page or the panel's
    heading; a tool opened on another panel keeps the focus the user gave it (design r5 R5-4). */
function useFocusBackOnClose(open: PanelTool | null, column: string) {
  const was = useRef(open);
  useEffect(() => {
    const closed = was.current !== null && open === null;
    was.current = open;
    const at = document.activeElement;
    const lost = !at || at === document.body || !!document.getElementById(panelId(column))?.contains(at);
    if (closed && lost) document.getElementById(panelId(column))?.querySelector<HTMLElement>("[data-lead]")?.focus();
  }, [open, column]);
}

/** One result: its finding, the dots, the statistic behind it, and what to do next. Compare and Plan open in place. */
export function ResultPanel({ board, metric, index = 0, span = 1, sameAs }: { board: Board; metric: MetricSpec; index?: number; span?: number; sameAs?: MetricSpec }) {
  const headId = useId();
  const [samples, setSamples] = useState(false);
  const [agreeing, setAgreeing] = useState(false);
  const [testing, setTesting] = useState(false);
  const onOpen = useOpenInExplore(board);
  // the fewest conditions with a value a trend needs (a trend of two is their comparison), as the engine serves it
  const trendMin = useAnalyses().data?.find((a) => a.id === board.tool)?.trend_min_groups ?? trendMinGroups();
  const open = board.open?.column === metric.column ? board.open.tool : null;
  useFocusBackOnClose(open, metric.column);
  const groups = board.groupsOf(metric.column);
  const tests = board.testsOf(metric.column);
  const tested = tests.some((t) => t.q !== null);
  // a measure the run did not test (e.g. a quant run's object counts): a side run of Compare groups tests it; never an
  // angle, which no rank test or trend reads (r13 corr M-new1)
  const testable = !metric.circular && tests.length === 0 && groups.filter((g) => g.n >= 2).length >= 2;
  const setTool = (t: PanelTool) => board.setOpen(t === open ? null : { column: metric.column, tool: t });
  const actions = (
    <>
      <PanelActions
        metric={metric}
        groups={groups}
        open={open}
        tested={tested}
        onTest={testable ? () => setTesting(true) : undefined}
        samples={samples}
        onTool={setTool}
        onFigure={() => board.setFigure(metric.column)}
        onTrend={!metric.circular && groups.filter((g) => g.n > 0).length >= trendMin ? () => board.setTrend(metric.column) : undefined}
        onAgree={board.all.length >= 2 ? () => setAgreeing(true) : undefined}
        onSamples={() => setSamples(!samples)}
      />
      {board.trend === metric.column && <TrendSetup board={board} metrics={[metric.column]} />}
      {agreeing && <AgreementSetup board={board} metric={metric} onClose={() => setAgreeing(false)} />}
      {testing && <TestSetup board={board} metrics={[metric.column]} onClose={() => setTesting(false)} />}
    </>
  );
  const shownSamples = samples && <SamplesTable metric={metric} groups={groups} />;
  const ctx: PanelContext = { board, metric, headId, groups, actions, samples: shownSamples, onClose: () => board.setOpen(null), index, span };
  if (open === "compare") return <ComparePanel ctx={ctx} />;
  if (open === "plan") return <PlanPanel ctx={ctx} />;
  return (
    // with its samples shown it takes the whole row; the last panel takes what its row leaves, so no hole is beside it
    <section id={panelId(metric.column)} className={clsx(s.panel, samples && s.spanning)} style={atStyle(index, span)} aria-labelledby={headId}>
      <div className={s.headRow}>
        <PanelHead id={headId} metric={metric} onTitle={tested ? () => setTool("compare") : undefined} />
        {actions}
      </div>
      {sameAs ? (
        <p className={s.finding}>The same value as {sameAs.label} in every sample, so it is {tests.some((t) => t.sameAs) ? "tested and drawn" : "drawn"} once, there.</p>
      ) : (
        <PanelBody board={board} metric={metric} groups={groups} tests={tests} tested={tested} onOpen={onOpen} />
      )}
      {shownSamples}
    </section>
  );
}

/** The lead's full sentence when it says more than the lead (censored or unmeasured conditions), behind "Why". */
function Lead({ lead, full, groups, title }: { lead: string; full: string; groups: readonly StripGroup[]; title?: string }) {
  const [open, setOpen] = useState(false);
  // conditions beyond the depths sampled, or with no value: the reason is the sentence's, not the lead's
  const more = full !== lead && groups.some((g) => (g.censoredAbove ?? 0) > 0 || (g.n === 0 && g.nPrimary > 0));
  return (
    <>
      <p className={s.finding} title={title}>
        {lead}
        {/* a space before "Why", so the sentence never reads "(censored)Why" when copied or read aloud (r14 ood L14) */}
        {more && " "}
        {more && (
          <button type="button" className={s.why} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Less" : "Why"}
          </button>
        )}
      </p>
      {more && open && <p className={clsx(s.caption, s.whole)}>{full}</p>}
    </>
  );
}

/** A panel's lead, its chart and the statistics under it; a measure no sample has a value for says so once, with no empty chart. */
function PanelBody({ board, metric, groups, tests, tested, onOpen }: { board: Board; metric: MetricSpec; groups: StripGroup[]; tests: Contrast[]; tested: boolean; onOpen: (path: string) => void }) {
  // the sentences name the conditions as the results list does, without the start they all share (r14 desktop L3), and cut
  // a long name (whole on hover), so panels side by side keep one height; the dots and the samples keep every name whole
  const listed = listedAs(groups, tests, board.control);
  // one condition, or one sample in each: the list's note ("One condition: no tests") says why for every card, so none repeats it (r29 real-data N6, r31 real-data F5)
  const noTests = groups.filter((g) => g.nPrimary > 0).length < 2 || oneSampleEach(board.groupsOf(board.spec.labelColumn));
  const line = noTests ? "" : captionLine(listed.tests, listed.groups, board.testedNames, metric.label, board.testedUnits, listed.control);
  // a full-depth window over stacks of different depths: only its pairs of one depth were tested, said on its pairs line (X16, paper L24)
  const caption = tested && mixedDepthNote(board.table, metric.column) && !line.startsWith("Not tested") ? `${line} · ${EQUAL_DEPTH_PAIRS}` : line;
  const o = board.omnibusOf(metric.column);
  // the test across all conditions: one line, for three or more conditions read with no control (with one, each is read against it)
  const across = groups.filter((g) => g.nPrimary > 0).length >= omnibusMinGroups() && board.control === null;
  const omnibus = tested && across ? omnibusText(o, listed.groups) : null;
  const plotted = groups.some((g) => g.points.length > 0);
  // the lead gives its pair's q: the statistics behind it on hover, never a second line saying it again
  const inLead = leadHasQ(metric, listed.groups, listed.tests);
  const showCaption = (plotted || (!tested && runReason(tests) !== null)) && (tested ? !inLead : !saysNotMain(caption));
  const showOmnibus = plotted && !!omnibus;
  // an angle is never ranked "highest / lowest" (r13 corr M-new1)
  const lead = metric.circular ? ANGLE_NOT_RANKED : findingLead(metric, listed.groups, listed.tests, o?.q ?? null, boardCaveat(board) !== null);
  return (
    <>
      <Lead lead={lead} full={metric.circular ? ANGLE_NOT_RANKED : findingSentence(metric, listed.groups, listed.tests)} groups={groups} title={[inLead ? caption : "", longNames(groups, listed.groups)].filter(Boolean).join("\n") || undefined} />
      {!plotted ? null : metric.circular ? (
        // an angle: a rose, so that 179° sits beside 1°
        <RoseOnly groups={angleGroups(groups)} period={metric.circular} title={metric.label} things="samples" />
      ) : (
        <JournalDots metric={metric} groups={groups} control={board.control} height={PANEL_CHART_H} options={sameCountText(board) ? COUNTS_SAID : undefined} stackOf={(l, g) => board.stacks.get(stackKey(g, l))} onOpen={onOpen} />
      )}
      {/* the statistics as a results sheet lists them, whole on hover; an untested measure says why in its head */}
      {/* untested: why, as the panel's footer ("Not tested: …"), the one place it is said on the board (r10 walk-1 IA1) */}
      {/* "not one of the main measures" is said once, on the results list's Not tested heading (aes N3) */}
      {/* a measure the run refused with a reason of its own says it, though no sample has a value to draw (r38 synthetic F2) */}
      {/* both at the panel's foot, so panels side by side end their last line on one baseline */}
      {(showCaption || showOmnibus) && (
        <div className={s.foot}>
          {showCaption && (
            <p className={s.caption} title={[caption, longNames(groups, listed.groups)].filter(Boolean).join("\n")}>
              {caption}
            </p>
          )}
          {showOmnibus && (
            <p className={s.caption} title={o ? omnibusHow(o) : omnibus}>
              {omnibus}
            </p>
          )}
        </div>
      )}
    </>
  );
}
