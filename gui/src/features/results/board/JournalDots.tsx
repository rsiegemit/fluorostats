import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import type { ScaleLinear } from "d3-scale";

import { chartWidth, useWidth } from "../hooks";
import { jitter, type MetricSpec, type StripGroup } from "../summaryModel";
import type { Pair } from "./compare";
import { JOURNAL, boxOf, colorOf, columnBand, countLines, dotScales, journalSides, meanText, tickText, type Margins } from "./dotScales";
import { MIN_WIDTH } from "../chartMargins";
import { DotTip, type Tip } from "./DotTip";
import { ANGLE, CHAR_EM, countCaption, MOST_COLUMNS, MOST_PITCH, nameLayout, type NameLayout } from "./labelLayout";
import { DOT_R, placeMeans, type MeanLabel } from "./meanLabels";
import { seriesGlyph } from "../SeriesMark";
import { CensoredArrow, Dot, Key, type Roving } from "./chartMarks";
import { JournalRows, rowArrow, rowNamesCut } from "./JournalRows";
import { samplesText, valueText, valueWithUnit, NO_SAMPLE_VALUE } from "./words";
import s from "./JournalDots.module.css";

export interface DotOptions {
  kind: "dots" | "box";
  dots: boolean;
  values: boolean;
  counts: boolean;
  /** The board's header already says every chart's count ("2 samples in each condition"): the caption under the
      names leaves it out and says only the rest (r12 aes N11). */
  countsSaid?: boolean;
}

const SCREEN: DotOptions = { kind: "dots", dots: true, values: true, counts: true };

/** A column's lines under its name, less the count the board's header says once for every panel (r13 aes N11). */
const shownCounts = (lines: string[], options: DotOptions) => (options.countsSaid ? lines.filter((l) => !/^\d+ samples?$/.test(l)) : lines);
/** The screen's options when the board says the count once for every panel. */
export const COUNTS_SAID: DotOptions = { ...SCREEN, countsSaid: true };
const R = DOT_R;
/** In ems: the first count line's baseline below the axis, before the name's depth. */
const COUNT_TOP = 3.2;
/** An angled name: its anchor right of the column's centre (ems) and its hanging baseline (also its mark's); a wrapped name's mark gap. */
const ANGLED = { shiftEm: 0.3, dy: "0.71em" } as const;
const WRAPPED_MARK_GAP = "0.35em";
/** In ems: one line of the count under a condition, the key line, and the room below the plot before either (two lines). */
const LINE = 1.4;
const KEY = 1.6;
const BASE_BOTTOM = 4;
/** In ems: how far an angled name hangs below the row of colour marks under the columns. */
const MARK_ROW = 1.1;
/** In ems: an angled name's mark (and, without one, the name) hangs this far above the names' baseline. */
const ANGLED_TOP = 0.6;
/** On screen, room under the last count line, so "1 no value" does not sit on the panel's edge (px, the 8-pt grid's step). */
const FOOT_PAD = 8;

interface Props {
  metric: MetricSpec;
  groups: StripGroup[];
  control: string | null;
  height: number;
  /** A fixed width (an exported figure); else the width of its place. */
  width?: number;
  /** The compared pair: drawn at full strength and bracketed, the others faded. */
  pair?: Pair | null;
  bracket?: string | null;
  options?: DotOptions;
  /** An exported figure: light paper, an axis line, a y-axis title, no pointer; gridlines only when asked. */
  figure?: { axisTitle: string; fontPx: number; grid?: boolean } | null;
  /** The stack file of a sample, when it can be opened in Explore. */
  /** A sample's stack, by its label and condition. */
  stackOf?: (label: string, group: string) => string | undefined;
  onOpen?: (path: string) => void;
}

/**
 * The chart's frame for its width `w`: the text sizes, how the names fit their columns
 * (on a line, on two, or angled: labelLayout), and the margins that hold the names, the
 * counts and the key below the plot, which keeps its height.
 */
function chartLayout({ metric, groups, control, pair = null, options = SCREEN, figure = null, height: plot }: Props, w: number) {
  // label spacing follows the text size
  const { em, namePx, left, right } = journalSides(figure ? figure.fontPx : null);
  // an exported figure says no "control" under a name: its grey says it, and every column's counts share one baseline
  const counts = options.counts ? groups.map((g) => shownCounts(countLines(g, g.name === control && !figure, metric.missingWhy), options)) : [];
  // the hollow dot's key: on screen once, in the board's header (BoardBar); a figure carries its own
  const keyed = !!figure && groups.some((g) => g.nAux > 0);
  // the value axis holds its widest tick ("4,000,000"), never cuts it at the chart's edge
  const tickChars = widestTick(groups, metric.format);
  const tickRoom = figure ? (tickChars * CHAR_EM + JOURNAL.figure.tickRoomEm) * em : tickChars * CHAR_EM * em + JOURNAL.tickLabel;
  const side = { left: Math.max(left, tickRoom), right };
  const band = columnBand(w, groups.length, side);
  const names = nameLayout(
    groups.map((g) => g.name),
    band,
    namePx,
    counts,
    em,
  );
  // angled names leave no room for a count under each: one line under them says every count
  const caption = options.counts && names.mode === "angled" ? countCaption(groups, metric.missingWhy, !options.countsSaid) || null : null;
  const lines = caption ? 1 : options.counts ? Math.max(options.countsSaid ? 0 : 1, ...counts.map((c) => c.length)) : 0;
  // on screen an angled name hangs below its colour mark (Name), a row's height lower
  // (a flat name has no depth: its count sits right under it)
  const nameDepth = names.mode === "wrap" ? names.depth * LINE * em : names.mode === "angled" ? names.depth * namePx + (figure ? 0 : MARK_ROW * em) : 0;
  const bottom = (2.6 + LINE * lines + (keyed ? KEY : 0)) * em + nameDepth + (figure ? 0 : FOOT_PAD);
  // an angled first name leans left past its column: the plot moves right to keep it in the figure
  const lean = names.mode === "angled" ? (names.lines[0]![0]!.length + 2) * CHAR_EM * namePx * Math.cos((ANGLE * Math.PI) / 180) : 0;
  // a saved figure's top value label keeps a label's height of paper above it (r10 aesthetic 14)
  const m: Margins = { top: (pair ? 3 * em : JOURNAL.topPlain) + (figure ? em : 0), ...side, left: side.left + Math.max(0, lean - side.left - band * JOURNAL.columnAt), bottom };
  return { em, keyed, names, namePx, nameDepth, caption, height: plot + Math.max(0, bottom - BASE_BOTTOM * em), m };
}

/** The characters of the value axis's widest tick label, as the chart will write them. */
function widestTick(groups: readonly StripGroup[], format: MetricSpec["format"]): number {
  if (!groups.some((g) => g.points.length > 0 || g.mean !== null)) return 0;
  const sc = dotScales(groups, format, 100, 100, { top: 0, right: 0, bottom: 0, left: 0 });
  return Math.max(0, ...sc.ticks.map((t) => tickText(t, format, sc.decimals, sc.numbers).length));
}

/** The width of an on-screen chart in a place `room` px wide: no wider than its columns at their widest pitch (MOST_PITCH) need. */
function pitched(props: Props, room: number): number {
  const { m } = chartLayout(props, room);
  return Math.min(room, Math.ceil(m.left + m.right + Math.max(1, props.groups.length) * MOST_PITCH));
}

/** The columns of the highest and the lowest mean: the panel's lead names them, so their values are always written. */
function extremes(groups: readonly StripGroup[]): number[] {
  const with_ = groups.map((g, i) => ({ m: g.mean, i })).filter((x): x is { m: number; i: number } => x.m !== null);
  if (!with_.length) return [];
  const top = with_.reduce((a, b) => (b.m > a.m ? b : a));
  const low = with_.reduce((a, b) => (b.m < a.m ? b : a));
  return [top.i, low.i];
}

/** The mean bar's half width in a column `band` px wide. */
const barHalf = (band: number) => Math.min(20, band * 0.3);

/**
 * Where each column's dots go (spread sideways where they would touch) and where its
 * mean's value is written, clear of every dot, bar and other value (meanLabels).
 */
function columnPlaces({ groups, metric, options = SCREEN, pair = null }: Props, sc: ReturnType<typeof dotScales>, m: Margins, w: number, h: number, em: number) {
  const band = sc.x.bandwidth();
  const cols = groups.map((g) => {
    const cx = (sc.x(g.name) ?? 0) + band * JOURNAL.columnAt;
    const offsets = jitter(
      g.points.map((p) => sc.y(p.value)),
      R,
      Math.max(0, Math.min(14, band * 0.18)),
    );
    return { cx, offsets };
  });
  const written = options.kind === "dots" && options.values;
  const labels = written
    ? placeMeans(
        groups.map((g, i) => ({
          cx: cols[i]!.cx,
          half: barHalf(band),
          y: g.mean === null ? null : sc.y(g.mean),
          text: g.mean === null ? null : meanText(g, metric.format, sc.numbers),
          dots: options.dots ? g.points.map((p, j) => ({ x: cols[i]!.cx + (cols[i]!.offsets[j] ?? 0), y: sc.y(p.value) })) : [],
        })),
        em,
        { left: m.left, right: w, top: pair ? m.top : JOURNAL.plotTop, bottom: h - m.bottom },
        extremes(groups),
      )
    : groups.map(() => null);
  return cols.map((c, i) => ({ ...c, label: labels[i] ?? null }));
}

/** A board's one chart orientation: each chart on it says whether it would draw rows (`say`), and every one draws rows when any does (`any`). */
interface Orientation {
  any: boolean;
  say: (chart: string, rows: boolean) => void;
}

/** The board's charts' one orientation (r13 aes X4); none outside a board (a figure, a tool's chart alone). */
export const BoardOrientation = createContext<Orientation | null>(null);

/** The orientation a board gives its charts (`BoardOrientation`). */
export function useBoardOrientation(): Orientation {
  const [rowed, setRowed] = useState<ReadonlySet<string>>(new Set());
  const say = useCallback(
    (chart: string, rows: boolean) =>
      setRowed((prev) => {
        if (prev.has(chart) === rows) return prev;
        return rows ? new Set([...prev, chart]) : new Set([...prev].filter((c) => c !== chart));
      }),
    [],
  );
  return useMemo(() => ({ any: rowed.size > 0, say }), [rowed, say]);
}

/** The journal dot chart: one column per condition (rows, past MOST_COLUMNS), every sample a dot, the mean a bar with its value, direct labels. */
export function JournalDots(props: Props) {
  // its place's width, measured here (the columns' own measure is gone while rows are drawn)
  const [ref, measured] = useWidth<HTMLDivElement>();
  const own = props.groups.length > MOST_COLUMNS || nameLayoutAt(props, props.width ?? chartWidth(measured, MIN_WIDTH.journal)) === "angled";
  // on a board, rows when any of its charts draws rows: one orientation for every panel, a wide panel too (r13 aes X4)
  const board = useContext(BoardOrientation);
  const say = board?.say;
  const chart = useId();
  useEffect(() => {
    if (!say) return;
    say(chart, own);
    return () => say(chart, false);
  }, [say, chart, own]);
  const rows = own || (!props.width && !!board?.any);
  // names that would have to lean (long, or many for the width) read level in rows instead: never angled
  return <div ref={ref} data-layout={rows ? "rows" : "columns"}>{rows ? <JournalRows {...props} options={props.options ?? SCREEN} /> : <JournalColumns {...props} />}</div>;
}

/**
 * Whether the chart, laid out as it is drawn at its `width` (in columns, or in rows when its names would lean),
 * cuts any condition's name short: the figure sheet offers a wider figure only then (r9 S28).
 */
export function namesCut(props: Props & { width: number }): boolean {
  const options = props.options ?? SCREEN;
  if (props.groups.length > MOST_COLUMNS || nameLayoutAt(props, props.width) === "angled") return rowNamesCut({ ...props, options }, props.width);
  return chartLayout(props, props.width).names.cut;
}

/** How the condition names would sit under columns in a place `room` px wide (flat, wrapped or angled). */
const nameLayoutAt = (props: Props, room: number) => chartLayout(props, props.width ?? pitched(props, room)).names.mode;

/** The journal dot chart in columns: every sample a dot, the mean a bar with its value, direct labels under the axis. */
function JournalColumns(props: Props) {
  const { metric, groups, pair = null, bracket = null, options = SCREEN, figure = null } = props;
  const [ref, measured] = useWidth<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [focus, setFocus] = useState(0);
  // on screen the chart takes its panel's width, its columns at their widest pitch centred in it; a figure its own width
  const w = props.width ?? chartWidth(measured, MIN_WIDTH.journal);
  const band = props.width ?? pitched(props, w);
  const { em, keyed, names, namePx, nameDepth, caption, height, m } = chartLayout(props, band);
  const all = groups.flatMap((g) => g.points);
  if (all.length === 0) return <p className={s.none}>{NO_SAMPLE_VALUE}</p>;
  const sc = dotScales(groups, metric.format, w, height, m, band);
  const places = columnPlaces(props, sc, m, w, height, em);
  const describe = groups.map((g) => `${g.name}: mean ${valueText(g.mean, metric)}, ${samplesText(g.n)}`).join("; ");
  // on screen the pair stands out; an exported figure keeps every condition at full strength (the bracket marks the pair)
  const faded = (name: string) => !figure && !!pair && name !== pair.a && name !== pair.b;
  const starts = groups.map((_, i) => groups.slice(0, i).reduce((a, g) => a + g.points.length, 0));
  // one tab stop per chart: the arrows, Home and End move between its samples
  const move = (to: number) => {
    const next = Math.max(0, Math.min(all.length - 1, to));
    setFocus(next);
    svg.current?.querySelector<SVGElement>(`[data-dot="${next}"]`)?.focus();
  };
  return (
    <div ref={ref} className={clsx(s.wrap, figure && s.figure)} style={figure ? { fontSize: figure.fontPx } : undefined} onMouseLeave={() => setTip((t) => (t?.pinned ? t : null))} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTip((t) => (t?.pinned ? t : null))}>
      {/* a figure keeps its real size (what it exports at), with a viewBox so its preview can scale down to fit */}
      <svg ref={svg} width={w} height={height} viewBox={figure ? `0 0 ${w} ${height}` : undefined} role={figure ? "img" : "group"} aria-label={`${metric.label}. ${describe}`} onClick={(e) => e.target === e.currentTarget && setTip(null)}>
        <Axis sc={sc} w={w} m={m} format={metric.format} figure={figure} height={height} />
        {groups.map((g, i) => (
          <Column
            key={g.name}
            g={g}
            sc={sc}
            m={m}
            em={em}
            h={height}
            metric={metric}
            options={options}
            control={g.name === props.control && !figure}
            faded={faded(g.name)}
            pointer={!figure}
            onTip={setTip}
            roving={{ start: starts[i]!, focus, move }}
            name={{ layout: names, lines: names.lines[i]!, px: namePx, depth: nameDepth }}
            place={places[i]!}
          />
        ))}
        {caption && (
          <text className={s.count} x={m.left} y={height - m.bottom + COUNT_TOP * em + nameDepth}>
            {caption}
          </text>
        )}
        {keyed && <Key x={m.left} y={height - 0.6 * em} color={colorOf(groups.find((g) => g.nAux > 0))} />}
        {pair && bracket !== null && <Bracket pair={pair} sc={sc} label={bracket} />}
      </svg>
      {tip && <DotTip tip={tip} metric={metric} path={props.stackOf?.(tip.point.label, tip.group)} onOpen={props.onOpen} onClose={() => setTip(null)} />}
    </div>
  );
}

interface AxisProps {
  sc: ReturnType<typeof dotScales>;
  w: number;
  m: Margins;
  format: MetricSpec["format"];
  figure: Props["figure"];
  height: number;
}

/** Gridlines and ticks; on a figure also the y-axis line and its title, and gridlines only when asked. */
function Axis({ sc, w, m, format, figure, height }: AxisProps) {
  const [y0, y1] = [height - m.bottom, m.top];
  return (
    <g>
      {sc.ticks.map((t) => (
        <g key={t}>
          {(!figure || figure.grid) && <line className={s.grid} x1={m.left} x2={w - m.right} y1={sc.y(t)} y2={sc.y(t)} />}
          {figure && <line className={s.axis} x1={m.left - JOURNAL.tick} x2={m.left} y1={sc.y(t)} y2={sc.y(t)} />}
          <text className={s.tick} x={m.left - JOURNAL.tickLabel} y={sc.y(t)} dy="0.32em" textAnchor="end">
            {tickText(t, format, sc.decimals, sc.numbers)}
          </text>
        </g>
      ))}
      {/* both axis lines, as a graph draws them: in a figure's ink, on screen hairlines */}
      <line className={figure ? s.axis : s.axisLine} x1={m.left} x2={m.left} y1={y0} y2={y1} />
      <line className={figure ? s.axis : s.axisLine} x1={m.left} x2={w - m.right} y1={y0} y2={y0} />
      {figure && (
        <>
          <text className={s.axisTitle} transform={`translate(14 ${(y0 + y1) / 2}) rotate(-90)`} textAnchor="middle">
            {figure.axisTitle}
          </text>
        </>
      )}
    </g>
  );
}

interface ColumnName {
  layout: NameLayout;
  /** This column's name as drawn. */
  lines: string[];
  px: number;
  /** The room every column's name takes below its first line, in px. */
  depth: number;
}

/** Where a column's dots sit sideways, and where its mean's value is written (null: not written). */
interface ColumnPlace {
  cx: number;
  offsets: number[];
  label: MeanLabel | null;
}

interface ColumnProps {
  name: ColumnName;
  g: StripGroup;
  sc: ReturnType<typeof dotScales>;
  m: Margins;
  em: number;
  h: number;
  metric: MetricSpec;
  options: DotOptions;
  control: boolean;
  faded: boolean;
  pointer: boolean;
  onTip: (t: Tip | null) => void;
}

/** One condition: its dots (or box and dots), the mean bar and value, its name and count. */
function Column({ g, sc, m, em, h, metric, options, control, faded, pointer, onTip, roving, name, place }: ColumnProps & { roving: Roving; place: ColumnPlace }) {
  const band = sc.x.bandwidth();
  const { cx, offsets } = place;
  const color = colorOf(g);
  // in a box plot the dots sit beside the box, never over its whiskers
  const beside = options.kind === "box" ? JOURNAL.boxW / 2 + R + 1 : 0;
  const arrow = rowArrow(g.censoredBounds ?? []);
  const counts = countLines(g, control, metric.missingWhy);
  const shown = shownCounts(counts, options);
  const summary = `${g.mean === null ? "No mean" : `Mean ${valueWithUnit(g.mean, metric)}`}, ${counts.join(", ")}`;
  return (
    <g>
      <g className={clsx(faded && s.faded)}>
        {options.kind === "box" && <Box g={g} cx={cx} y={sc.y} color={color} />}
        {options.dots &&
          g.points.map((p, i) => (
            <Dot key={`${p.label}-${i}`} p={p} x={cx + beside + (offsets[i] ?? 0)} y={sc.y(p.value)} color={color} series={g.series} group={g.name} summary={summary} metric={metric} pointer={pointer} onTip={onTip} index={roving.start + i} roving={roving} />
          ))}
        {/* its censored samples: one arrow up to the axis's top from the shallowest bound, their count under it (r12 aes N9), as rows draw them */}
        {options.dots && arrow && <CensoredArrow g={g} bound={arrow.bound} from={arrow.bound === null ? null : sc.y(arrow.bound)} to={sc.y.range()[1]!} at={cx + beside} along="y" color={color} count={(g.censoredBounds ?? []).length} />}
        {/* one sample is its own mean: the dot alone, no bar over it */}
        {options.kind === "dots" && g.mean !== null && g.n > 1 && <MeanBar mean={g.mean} text={meanText(g, metric.format, sc.numbers)} cx={cx} y={sc.y} half={barHalf(band)} label={place.label} />}
      </g>
      <g className={clsx(faded && s.fadedLabel)}>
        {/* the name in ink, on screen with its colour as a dot before it (coloured text is harder to read);
            an exported figure has none: there the column's place already says the condition */}
        <Name g={g} cx={cx} y={h - m.bottom + 1.8 * em} em={em} name={name} color={pointer ? color : null} tip={name.layout.mode === "angled" ? summary : null} />
        {options.counts && name.layout.mode !== "angled" && (
          <text className={s.count} x={cx} y={h - m.bottom + (COUNT_TOP - LINE) * em + name.depth} textAnchor="middle">
            {shown.map((line, i) => (
              <tspan key={line} x={cx} dy={`${LINE}em`}>
                {line}
                {/* read as a list ("2 samples, 3 extra stop short"), never run together; no width on the chart */}
                {i < shown.length - 1 && <tspan fontSize={0}>, </tspan>}
              </tspan>
            ))}
          </text>
        )}
      </g>
    </g>
  );
}

/**
 * A condition's name under its column, in ink: on screen its colour (and, past the twelve
 * colours, its shape) as a mark before it (coloured text is harder to read); an exported
 * figure has none, as the column's place already says the condition. Two lines, or
 * angled, when the column is narrow; cut short, the whole name is its tooltip.
 */
function Name({ g, cx, y, em, name, color, tip }: { g: StripGroup; cx: number; y: number; em: number; name: ColumnName; color: string | null; tip: string | null }) {
  const mark = color && (
    <tspan className={s.nameDot} style={{ fill: color }} aria-hidden="true">
      {seriesGlyph(g.series)}
    </tspan>
  );
  // the whole name when it is cut, and its count when the names are angled (the count is not under it)
  const title = name.layout.cut || tip ? <title>{tip ? `${g.name}: ${tip}` : g.name}</title> : null;
  if (name.layout.mode === "angled") {
    // the mark stands upright under its column, a row of them like a key; the name hangs from it
    const top = y - ANGLED_TOP * em + (mark ? MARK_ROW * em : 0);
    return (
      <g>
        {mark && (
          <text className={s.nameMark} x={cx} y={y - ANGLED_TOP * em} dy={ANGLED.dy} textAnchor="middle" aria-hidden="true">
            {mark}
          </text>
        )}
        <text className={s.name} x={cx + ANGLED.shiftEm * em} y={top} dy={ANGLED.dy} textAnchor="end" transform={`rotate(${-ANGLE} ${cx + ANGLED.shiftEm * em} ${top})`}>
          {title}
          {name.lines[0]}
        </text>
      </g>
    );
  }
  return (
    <text className={s.name} x={cx} y={y} textAnchor="middle">
      {title}
      {name.lines.map((line, i) => (
        <tspan key={line} x={cx} dy={i === 0 ? undefined : `${LINE * (em / name.px)}em`}>
          {i === 0 && mark}
          {i === 0 && mark ? <tspan dx={WRAPPED_MARK_GAP}>{line}</tspan> : line}
        </tspan>
      ))}
    </text>
  );
}

/** The mean as a bar across the column, its value where meanLabels found room (else the bar's tooltip says it). */
function MeanBar({ mean, text, cx, y, half, label }: { mean: number; text: string; cx: number; y: ScaleLinear<number, number>; half: number; label: MeanLabel | null }) {
  return (
    <g>
      <line className={s.mean} x1={cx - half} x2={cx + half} y1={y(mean)} y2={y(mean)}>
        {!label && <title>{`Mean ${text}`}</title>}
      </line>
      {label && (
        <text className={clsx(s.meanValue, label.at !== "right" && label.at !== "left" && s.meanAbove)} x={label.x} y={label.y} dy="0.32em" textAnchor={label.anchor}>
          {text}
        </text>
      )}
    </g>
  );
}

function Box({ g, cx, y, color }: { g: StripGroup; cx: number; y: ScaleLinear<number, number>; color: string }) {
  const b = boxOf(g.points.filter((p) => !p.aux).map((p) => p.value));
  if (!b) return null;
  return (
    <g className={s.box} style={{ stroke: color }}>
      <line x1={cx} x2={cx} y1={y(b.low)} y2={y(b.q1)} />
      <line x1={cx} x2={cx} y1={y(b.q3)} y2={y(b.high)} />
      <rect x={cx - JOURNAL.boxW / 2} width={JOURNAL.boxW} y={y(b.q3)} height={Math.max(1, y(b.q1) - y(b.q3))} />
      <line className={s.median} x1={cx - JOURNAL.boxW / 2} x2={cx + JOURNAL.boxW / 2} y1={y(b.median)} y2={y(b.median)} />
    </g>
  );
}

/** The bracket joining the compared pair, its label above. */
function Bracket({ pair, sc, label }: { pair: Pair; sc: ReturnType<typeof dotScales>; label: string }) {
  const at = (name: string) => (sc.x(name) ?? 0) + sc.x.bandwidth() * JOURNAL.columnAt;
  const [x1, x2] = [at(pair.a), at(pair.b)].sort((a, b) => a - b) as [number, number];
  const top = sc.y.range()[1]! - JOURNAL.bracketTop;
  const drop = top + JOURNAL.bracketDrop;
  return (
    <g className={s.bracket}>
      <path d={`M${x1} ${drop}V${top}H${x2}V${drop}`} />
      <text x={(x1 + x2) / 2} y={top - JOURNAL.bracketRise} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

