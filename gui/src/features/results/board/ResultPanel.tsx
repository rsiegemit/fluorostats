import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { ActionMenu, defaultValues, type ActionItem } from "@/components";
import { useApp } from "@/app/store";
import { useAnalyses } from "@/api/hooks";
import { ANGLE_NOT_RANKED, labelWithUnit } from "@/lib/metrics";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { dirname } from "@/lib/format";
import { downloadBlob } from "@/lib/download";
import { chartFileName } from "@/lib/chartExport";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import type { Board, PanelTool } from "./useBoard";
import { EQUAL_DEPTH_PAIRS, captionLine, findingLead, findingSentence, leadHasQ, longNames, mixedDepthNote, saysNotMain } from "./findings";
import { OMNIBUS_MIN, omnibusHow, omnibusText } from "./omnibus";
import { boardCaveat, sameCountText } from "../BoardBar";
import { COUNTS_SAID, JournalDots } from "./JournalDots";
import { RoseOnly, type AngleGroup } from "../RoseChart";
import { ComparePanel } from "./ComparePanel";
import { PlanPanel } from "./PlanPanel";
import { SamplesTable, samplesCsv } from "./SamplesTable";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { trendMinGroups } from "@/lib/trendMin";
import { PANEL_CHART_H, TOOLS } from "./tools";
import { parentRunOf, runSettingsFor, stackKey } from "./runFacts";
import { isSecondary } from "./words";
import { listedAs } from "./conditionNames";
import { inRun, useRunSaveName } from "../runSaveName";
import s from "./Board.module.css";

/** Each condition's primary samples as angles, for the rose. */
const angleGroups = (groups: StripGroup[]): AngleGroup[] =>
  groups.map((g) => ({ name: g.name, series: g.series, color: g.color, values: g.points.filter((p) => !p.aux).map((p) => p.value) }));

/** Open a sample's stack in Explore under the run's own analysis and settings, so its numbers are the dot's (r7 H2). */
export function useOpenInExplore(board: Pick<Board, "run" | "tool">) {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  const applyRun = useAnalyze((st) => st.applyRun);
  const analysis = useAnalyses().data?.find((a) => a.id === board.tool);
  return (path: string) => {
    if (analysis) {
      const { values, blank, blanks, name } = runSettingsFor(analysis, board.run, path);
      applyRun({ name, analysis: analysis.id, stack: path, ...(blanks && { blanks }) }, { ...defaultValues(analysis.params), ...values }, blank === undefined ? null : { folder: dirname(path), path: blank });
    }
    openStack(path);
    navigate("/");
  };
}

/**
 * A measure's name with its unit as `labelWithUnit` writes it everywhere, split where the unit goes in: the name
 * before and after it, and the unit's own text (" (µm)", ", %"), "" when the name says its unit already.
 */
export function unitParts(label: string, unit: string | null | undefined): [string, string, string] {
  // one form everywhere, the axis's: a name that ends in brackets takes its unit inside them, "Viability (by area, %)" (aes R2, walk-4 N12)
  const full = labelWithUnit(label, unit);
  let head = 0;
  while (head < label.length && label[head] === full[head]) head++;
  let tail = 0;
  while (tail < label.length - head && label[label.length - 1 - tail] === full[full.length - 1 - tail]) tail++;
  return [label.slice(0, head), full.slice(head, full.length - tail), label.slice(label.length - tail)];
}

/** A range in a name ("0–100 µm"): kept on one line, never broken after its dash (r12 desktop X11). */
const RANGE = /(\d[\d.,]*–\d[\d.,]*(?:\s(?:µm|px|slices|h|%))?)/;

/** Text with each range held on one line (`RANGE`), its words otherwise as they are. */
export function NoBreakRanges({ text }: { text: string }) {
  return (
    <>
      {text.split(RANGE).map((part, i) =>
        i % 2 ? (
          <span key={i} className={s.range}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A measure's name with its unit in one form wherever the board names it (panel heads, the results list), the unit in grey. */
const unitOf = (metric: Pick<MetricSpec, "format" | "unit">) => (metric.format === "percent" ? "%" : metric.format === "fold" ? "×" : metric.unit);

/** `MeasureName`'s words as one plain text, for a control's accessible name: its drawn spans would be joined with a stray
    space before the comma ("(µm) , 0–50 µm") in WebKit (r14 desktop L5). */
export const measureText = (metric: Pick<MetricSpec, "label" | "format" | "unit">) => unitParts(metric.label, unitOf(metric)).join("");

export function MeasureName({ metric, className, unitClass }: { metric: Pick<MetricSpec, "label" | "format" | "unit">; className?: string; unitClass?: string }) {
  const [before, unit, after] = unitParts(metric.label, unitOf(metric));
  return (
    <span className={className}>
      <NoBreakRanges text={before} />
      {unit && <span className={unitClass}>{unit}</span>}
      <NoBreakRanges text={after} />
    </span>
  );
}

/** The panel's head: the measure and its unit, one pattern for every measure ("Penetration constant λ (µm)", "Normalised AUC (µm), 0–100 µm"), as its axis reads; the unit in grey. */
export function PanelHead({ id, metric, onTitle }: { id: string; metric: MetricSpec; onTitle?: () => void }) {
  const title = <MeasureName metric={metric} className={s.title} unitClass={s.unit} />;
  return (
    <h2 id={id} className={s.head} aria-label={onTitle ? undefined : measureText(metric)}>
      {onTitle ? (
        <button type="button" className={s.titleButton} aria-label={measureText(metric)} onClick={onTitle}>
          {title}
        </button>
      ) : (
        title
      )}
    </h2>
  );
}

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
export function PanelActions({ metric, groups, open, tested, onTest, samples, onTool, onFigure, onTrend, onAgree, onSamples }: ActionsProps) {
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
        <button type="button" className={clsx(s.action, lead.on && s.actionOn)} aria-pressed={lead.on} aria-label={tested ? `${lead.tool.name} on ${metric.label}` : lead.tool.name.replace("this measure", metric.label)} title={lead.tool.name} onClick={lead.run}>
          {lead.tool.word}
        </button>
      )}
      <ActionMenu label={`More for ${metric.label}`} icon={<MoreHorizontal {...ICON_LG} />} items={items} />
    </div>
  );
}

/** The state a panel shares with its tools: its measure, its samples and tests, and its actions. */
export interface PanelContext {
  board: Board;
  metric: MetricSpec;
  headId: string;
  groups: StripGroup[];
  actions: ReactNode;
  samples: ReactNode;
  onClose: () => void;
  /** The panel's place on the board, which keeps it in its cell and puts an opened tool under its row. */
  index: number;
  /** The board columns it spans (the last panel takes what its row leaves). */
  span: number;
}

/** A panel's place on the board as the CSS its grid orders by (Board.module.css, .panel and .expansion), and the columns it spans. */
const atStyle = (index: number, span = 1) => ({ "--at": index, "--span": span }) as CSSProperties;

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
  const line = captionLine(listed.tests, listed.groups, board.testedNames, metric.label, board.testedUnits, listed.control);
  // a full-depth window over stacks of different depths: only its pairs of one depth were tested, said on its pairs line (X16, paper L24)
  const caption = tested && mixedDepthNote(board.table, metric.column) && !line.startsWith("Not tested") ? `${line} · ${EQUAL_DEPTH_PAIRS}` : line;
  const o = board.omnibusOf(metric.column);
  // the test across all conditions: one line, for three or more conditions read with no control (with one, each is read against it)
  const across = groups.filter((g) => g.nPrimary > 0).length >= OMNIBUS_MIN && board.control === null;
  const omnibus = tested && across ? omnibusText(o, listed.groups) : null;
  const plotted = groups.some((g) => g.points.length > 0);
  // the lead gives its pair's q: the statistics behind it on hover, never a second line saying it again
  const inLead = leadHasQ(metric, listed.groups, listed.tests);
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
      {plotted && (tested ? !inLead : !saysNotMain(caption)) && (
        <p className={s.caption} title={[caption, longNames(groups, listed.groups)].filter(Boolean).join("\n")}>
          {caption}
        </p>
      )}
      {plotted && omnibus && (
        <p className={s.caption} title={o ? omnibusHow(o) : omnibus}>
          {omnibus}
        </p>
      )}
    </>
  );
}

/** The element id of a measure's panel, which the results list scrolls to. */
export const panelId = (column: string) => `result-${column}`;

/**
 * A panel opened in place: the result stays in its cell, and the tool opens as a row of
 * its own under the panel's row, across the board. No other panel changes column; the
 * rows below move down by the tool's height.
 */
/** How long after a tool opens a closing palette may still hand focus back to the page. */
const FOCUS_SETTLE_MS = 150;

export function WidePanel({ ctx, tool, left, onCopy, copyState, children }: { ctx: PanelContext; tool: string; left: ReactNode; onCopy: () => void; copyState: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  // the tool opens under the row: keep it in view; opened from the palette or an address (focus on nothing, or on the
  // run's title that arrival gave it), focus moves to the tool's head, never away from a control the user is on (a11y R6)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
    const lost = () => {
      const at = document.activeElement;
      return !at || at === document.body || at.tagName === "H1";
    };
    const land = () => lost() && head.current?.focus({ preventScroll: true });
    land();
    // a palette that closed as the tool opened hands focus back a moment later (Firefox): landed again then, once
    const later = window.setTimeout(land, FOCUS_SETTLE_MS);
    return () => window.clearTimeout(later);
  }, []);
  const { onClose } = ctx;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && e.target instanceof HTMLElement && e.target.tagName !== "SELECT") onClose();
  };
  return (
    <>
      <section id={panelId(ctx.metric.column)} className={clsx(s.panel, s.opened)} style={atStyle(ctx.index, ctx.span)} aria-labelledby={ctx.headId} onKeyDown={onKeyDown}>
        <div className={s.headRow}>
          <PanelHead id={ctx.headId} metric={ctx.metric} />
          {ctx.actions}
        </div>
        {left}
        {ctx.samples}
      </section>
      <section ref={ref} className={s.expansion} style={{ ...atStyle(ctx.index), "--row-end": ctx.index | 1 } as CSSProperties} aria-label={tool} onKeyDown={onKeyDown}>
        <div className={s.toolHead}>
          <span ref={head} className={s.toolName} tabIndex={-1}>
            {tool}
          </span>
          <button type="button" className={s.quiet} onClick={onCopy}>
            {copyState}
          </button>
          <button type="button" className={s.quiet} onClick={ctx.onClose}>
            Close
          </button>
        </div>
        {children}
      </section>
    </>
  );
}
