// The journal dot chart turned on its side, for many conditions: one row per condition,
// its name on the left (never angled), its samples as dots along a value axis, the mean a
// tick across the row, and every mean's value in one column on the right, like a table.

import { useRef, useState } from "react";
import clsx from "clsx";
import { scaleLinear, type ScaleLinear } from "d3-scale";

import { chartWidth, useWidth } from "../hooks";
import { seriesGlyph } from "../SeriesMark";
import { jitter, tickDecimals, type MetricSpec, type StripGroup } from "../summaryModel";
import type { Pair } from "./compare";
import { CensoredArrow, Dot, Key } from "./chartMarks";
import { JOURNAL, boxOf, chartNumbers, colorOf, countLines, drawnValues, journalSides, meanText, missingValue, shareFloor, tickText, valuePad } from "./dotScales";
import { MIN_WIDTH } from "../chartMargins";
import { DotTip, type Tip } from "./DotTip";
import { CHAR_EM, countCaption, shortNames } from "./labelLayout";
import { DOT_R } from "./meanLabels";
import { samplesText, valueText, valueWithUnit, NO_SAMPLE_VALUE } from "./words";
import type { DotOptions } from "./JournalDots";
import s from "./JournalDots.module.css";

/** In ems of the chart's text: a row's height, the room between the names and the plot, and between the plot and the means. */
const ROW_EM = 2.4;
const NAME_GAP_EM = 1;
const MEAN_GAP_EM = 1.2;
/** In ems: the room under the plot for the tick values, then for the counts' line and the key. */
const TICKS_EM = 2;
const LINE_EM = 1.4;
const KEY_EM = 1.6;
/** In ems: the tick values' middle below the axis; the axis title (or caption) below the ticks' room; the "mean" heading above the first row; a name's mark left of the name. */
const TICK_EM = 1.2;
const TITLE_EM = 0.9;
const MEAN_HEAD_EM = 0.6;
const MARK_EM = 0.8;
/** In ems: the caption's left edge before the names' marks. */
const CAPTION_INSET_EM = 1.2;
/** The names take at most this share of the width; a longer name is cut, whole on hover. */
const NAME_SHARE = 0.36;
/** A mean's tick reaches this share of the row above and below its centre. */
const TICK_REACH = 0.34;
/** Dots of one row spread up and down at most this share of the row. */
const SPREAD = 0.26;
/** In ems: the room a bracket takes right of the means, beside its written q (a figure) or alone (on screen). */
const BRACKET_EM = { labelled: 1.8, bare: 1.2 } as const;
/** On screen, room under the last line so it does not sit on the panel's edge (px, the 8-pt grid's step). */
const FOOT_PAD = 8;
/** In ems: the edge kept between the text and the chart's sides; a saved figure keeps about 2 mm of paper round its text (r10 aesthetic 14, OOD P56). */
const EDGE_EM = 0.5;
const FIGURE_EDGE_EM = 1;

interface Props {
  metric: MetricSpec;
  groups: StripGroup[];
  control: string | null;
  width?: number;
  pair?: Pair | null;
  bracket?: string | null;
  options: DotOptions;
  figure?: { axisTitle: string; fontPx: number; grid?: boolean } | null;
  /** A sample's stack, by its label and condition. */
  stackOf?: (label: string, group: string) => string | undefined;
  onOpen?: (path: string) => void;
}


/** A row's censored samples as one arrow (walk-5 L18): from the shallowest bound any of them lies beyond, or the stack's end when none is known; null for none. */
export function rowArrow(bounds: readonly (number | null)[]): { bound: number | null } | null {
  if (!bounds.length) return null;
  const known = bounds.filter((b): b is number => b !== null);
  return { bound: known.length ? Math.min(...known) : null };
}

/** The chart's frame at width `w`: its text sizes, the name, plot and mean columns, and its height. */
function rowsLayout({ metric, groups, pair = null, bracket = null, options, figure = null }: Props, w: number) {
  const { em, namePx } = journalSides(figure ? figure.fontPx : null);
  // a glyph may overhang its advance by a little (one engine's fonts more than another's): the text keeps an edge inside the chart
  const edge = (figure ? FIGURE_EDGE_EM : EDGE_EM) * em;
  const markW = edge + (figure ? 0 : 1.2 * em);
  const longest = Math.max(...groups.map((g) => g.name.length));
  const nameChars = Math.max(4, Math.min(longest, Math.floor((w * NAME_SHARE - markW) / (CHAR_EM * namePx))));
  const nameW = markW + nameChars * CHAR_EM * namePx;
  // a condition with samples but no mean says why in the mean column, in the muted count style
  // one notation and precision for the chart's means and ticks (`chartNumbers`)
  const numbers = chartNumbers(groups, metric.format);
  const values = options.kind === "dots" && options.values ? groups.map((g) => (g.mean === null ? (g.nPrimary > 0 ? missingValue(g, metric.missingWhy) : "") : meanText(g, metric.format, numbers))) : [];
  const meanW = values.length ? Math.max(4, ...values.map((v) => v.length)) * CHAR_EM * em : 0;
  // on screen the bracket alone, its q in Compare's facts beside the chart (and on hover): the plot keeps its width
  // (r10 injection N8); a figure writes the q beside its bracket
  const bracketW = pair && bracket !== null ? (figure ? bracket.length * CHAR_EM + BRACKET_EM.labelled : BRACKET_EM.bare) * em : 0;
  const row = ROW_EM * em;
  // the counts differ between rows (or some samples have no value): each row's own count beside its name, under "samples"
  const counts = options.counts ? rowCounts(groups) : [];
  const countW = counts.length ? Math.max(COUNT_HEAD.length, ...counts.map((c) => c.length)) * CHAR_EM * em : 0;
  const top = (values.length || counts.length ? 1.6 * em : 0.6 * em) + (figure ? FIGURE_EDGE_EM * em : 0);
  const plot = {
    left: nameW + (countW ? countW + NAME_GAP_EM * em : 0) + NAME_GAP_EM * em,
    right: w - meanW - (meanW ? MEAN_GAP_EM * em : 0.5 * em) - bracketW - edge,
  };
  // the counts said once under the rows when every row has the same; else only what the rows' counts leave out
  const caption = options.counts ? countCaption(groups, metric.missingWhy, !counts.length && !options.countsSaid) || null : null;
  // the hollow dot's key: on screen once, in the board's header (BoardBar); a figure carries its own
  const keyed = !!figure && groups.some((g) => g.nAux > 0);
  const titled = figure ? LINE_EM * em : 0;
  const bottom = TICKS_EM * em + titled + (caption ? LINE_EM * em : 0) + (keyed ? KEY_EM * em : 0) + (figure ? 0 : FOOT_PAD);
  const height = top + groups.length * row + bottom;
  return {
    numbers,
    em,
    namePx,
    nameChars,
    markW,
    values,
    row,
    top,
    plot,
    caption,
    keyed,
    height,
    counts,
    countRight: nameW + countW + NAME_GAP_EM * em,
    base: top + groups.length * row,
    meanRight: w - bracketW - edge,
  };
}

/** Whether the rows, laid out at width `w`, draw any condition's name cut short (whole in its tooltip). */
export function rowNamesCut(props: Props, w: number): boolean {
  const names = props.groups.map((g) => g.name);
  const drawn = shortNames(names, rowsLayout(props, w).nameChars);
  return drawn.some((n, i) => n !== names[i]);
}

/** The heading over the rows' counts: the same word the columns' counts use ("3 samples"). */
const COUNT_HEAD = "samples";

/**
 * Each row's count when the rows' counts differ or some samples have no value ("3", "0 of 6" for a row whose six
 * samples are censored or unmeasured); none when every row has the same count, which the caption says once.
 */
function rowCounts(groups: readonly StripGroup[]): string[] {
  const lacking = (g: StripGroup) => g.nPrimary > g.n;
  if (new Set(groups.map((g) => g.n)).size < 2 && !groups.some(lacking)) return [];
  return groups.map((g) => (lacking(g) ? `${g.n} of ${g.nPrimary}` : String(g.n)));
}

/** The value scale along the rows, over every drawn value; zero is kept when nothing is negative. */
function valueScale(groups: readonly StripGroup[], format: MetricSpec["format"], from: number, to: number) {
  const all = drawnValues(groups);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const pad = valuePad(lo, hi) * JOURNAL.rowsPad;
  const x = scaleLinear()
    .domain([shareFloor(format, lo, pad), hi + pad])
    // one dot's radius kept clear of the mean column: a dot at the largest value never runs into its numbers
    .range([from, to - DOT_R])
    .nice(4);
  // a share never passes 100 %: its axis stops there (as the columns' does, dotScales)
  const [d0, d1] = x.domain() as [number, number];
  if (format === "percent" && lo >= 0 && hi <= 1 && d1 > 1) x.domain([d0, 1]);
  return x;
}

/** The journal dot chart in rows: chosen by JournalDots when there are too many conditions for columns. */
export function JournalRows(props: Props) {
  const { metric, groups, pair = null, bracket = null, figure = null } = props;
  const [ref, measured] = useWidth<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [focus, setFocus] = useState(0);
  // the panel's whole width: a chart narrower than its panel leaves a strip of paper beside it
  const w = props.width ?? chartWidth(measured, MIN_WIDTH.journal);
  const L = rowsLayout(props, w);
  const all = groups.flatMap((g) => g.points);
  if (all.length === 0) return <p className={s.none}>{NO_SAMPLE_VALUE}</p>;
  const x = valueScale(groups, metric.format, L.plot.left, L.plot.right);
  const describe = groups.map((g) => `${g.name}: mean ${valueText(g.mean, metric)}, ${samplesText(g.n)}`).join("; ");
  const starts = groups.map((_, i) => groups.slice(0, i).reduce((a, g) => a + g.points.length, 0));
  const move = (to: number) => {
    const next = Math.max(0, Math.min(all.length - 1, to));
    setFocus(next);
    svg.current?.querySelector<SVGElement>(`[data-dot="${next}"]`)?.focus();
  };
  const yOf = (i: number) => L.top + (i + 0.5) * L.row;
  // an exported figure keeps every condition at full strength (the bracket marks the pair)
  const faded = (name: string) => !figure && !!pair && name !== pair.a && name !== pair.b;
  return (
    <div ref={ref} className={clsx(s.wrap, figure && s.figure)} style={figure ? { fontSize: figure.fontPx } : undefined} onMouseLeave={() => setTip((t) => (t?.pinned ? t : null))} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTip((t) => (t?.pinned ? t : null))}>
      <svg
        ref={svg}
        width={w}
        height={L.height}
        viewBox={figure ? `0 0 ${w} ${L.height}` : undefined}
        role={figure ? "img" : "group"}
        aria-label={`${metric.label}. ${describe}`}
        onClick={(e) => e.target === e.currentTarget && setTip(null)}
      >
        <RowAxis x={x} L={L} format={metric.format} figure={figure} />
        {L.values.length > 0 && (
          <text className={s.count} x={L.meanRight} y={L.top - MEAN_HEAD_EM * L.em} textAnchor="end">
            mean
          </text>
        )}
        {L.counts.length > 0 && (
          <text className={s.count} x={L.countRight} y={L.top - MEAN_HEAD_EM * L.em} textAnchor="end">
            {COUNT_HEAD}
          </text>
        )}
        {groups.map((g, i) => (
          <Row key={g.name} g={g} i={i} y={yOf(i)} x={x} L={L} props={props} faded={faded(g.name)} focus={focus} move={move} start={starts[i]!} onTip={setTip} />
        ))}
        {L.caption && (
          <text className={s.count} x={figure ? L.markW : Math.max(0, L.markW - CAPTION_INSET_EM * L.em)} y={L.base + (TICKS_EM + TITLE_EM) * L.em + (figure ? LINE_EM * L.em : 0)}>
            {L.caption}
          </text>
        )}
        {L.keyed && <Key x={L.plot.left} y={L.height - (figure ? 0.6 * L.em : FOOT_PAD + 0.2 * L.em)} color={colorOf(groups.find((g) => g.nAux > 0))} />}
        {pair && bracket !== null && <RowBracket a={groups.findIndex((g) => g.name === pair.a)} b={groups.findIndex((g) => g.name === pair.b)} yOf={yOf} x={L.meanRight + 0.4 * L.em} label={bracket} written={!!figure} em={L.em} />}
      </svg>
      {tip && <DotTip tip={tip} metric={metric} path={props.stackOf?.(tip.point.label, tip.group)} onOpen={props.onOpen} onClose={() => setTip(null)} />}
    </div>
  );
}

/** The value axis under the rows: gridlines and tick values; on a figure also the axis line and its title, and gridlines only when asked. */
function RowAxis({ x, L, format, figure }: { x: ScaleLinear<number, number>; L: ReturnType<typeof rowsLayout>; format: MetricSpec["format"]; figure: Props["figure"] }) {
  const ticks = x.ticks(4);
  const decimals = tickDecimals(ticks, (format === "percent" ? 100 : 1) / L.numbers.div);
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          {(!figure || figure.grid) && <line className={s.grid} x1={x(t)} x2={x(t)} y1={L.top} y2={L.base} />}
          <text className={s.tick} x={x(t)} y={L.base + TICK_EM * L.em} dy="0.32em" textAnchor="middle">
            {tickText(t, format, decimals, L.numbers)}
          </text>
        </g>
      ))}
      {/* the value axis's line, as a graph draws it: in a figure's ink, on screen a hairline */}
      <line className={figure ? s.axis : s.axisLine} x1={L.plot.left} x2={L.plot.right} y1={L.base} y2={L.base} />
      {figure && (
        <>
          <text className={s.axisTitle} x={(L.plot.left + L.plot.right) / 2} y={L.base + (TICKS_EM + TITLE_EM) * L.em} textAnchor="middle">
            {figure.axisTitle}
          </text>
        </>
      )}
    </g>
  );
}

interface RowProps {
  g: StripGroup;
  i: number;
  y: number;
  x: ScaleLinear<number, number>;
  L: ReturnType<typeof rowsLayout>;
  props: Props;
  faded: boolean;
  focus: number;
  move: (to: number) => void;
  start: number;
  onTip: (t: Tip | null) => void;
}

/** One condition's row: its name, its dots (or box and dots), its mean's tick and value. */
function Row({ g, i, y, x, L, props, faded, focus, move, start, onTip }: RowProps) {
  const { metric, options, figure = null, control } = props;
  const color = colorOf(g);
  const counts = countLines(g, g.name === control, metric.missingWhy);
  const summary = `${g.mean === null ? "No mean" : `Mean ${valueWithUnit(g.mean, metric)}`}, ${counts.join(", ")}`;
  const name = shortNames(props.groups.map((o) => o.name), L.nameChars)[i] ?? g.name;
  const arrow = rowArrow(g.censoredBounds ?? []);
  const offsets = jitter(
    g.points.map((p) => x(p.value)),
    DOT_R,
    L.row * SPREAD,
  );
  return (
    <g data-row={i}>
      <g className={clsx(faded && s.faded)}>
        {options.kind === "box" && <RowBox g={g} y={y} x={x} color={color} half={L.row * TICK_REACH} />}
        {options.dots &&
          g.points.map((p, j) => (
            <Dot
              key={`${p.label}-${j}`}
              p={p}
              x={x(p.value)}
              y={y + (offsets[j] ?? 0)}
              color={color}
              series={g.series}
              group={g.name}
              summary={summary}
              metric={metric}
              pointer={!figure}
              onTip={onTip}
              index={start + j}
              roving={{ start, focus, move }}
            />
          ))}
        {/* its censored samples: arrows from each one's bound to the axis's end, spread across the row as its dots are */}
        {options.dots && arrow && <CensoredArrow g={g} bound={arrow.bound} from={arrow.bound === null ? null : x(arrow.bound)} to={x.range()[1]!} at={y} along="x" color={color} count={(g.censoredBounds ?? []).length} />}
        {/* one sample is its own mean: the dot alone, no tick over it */}
        {options.kind === "dots" && g.mean !== null && g.n > 1 && (
          <line className={s.mean} x1={x(g.mean)} x2={x(g.mean)} y1={y - L.row * TICK_REACH} y2={y + L.row * TICK_REACH}>
            {!L.values[i] && <title>{`Mean ${meanText(g, metric.format, L.numbers)}`}</title>}
          </line>
        )}
        {L.values[i] && (
          <text className={g.mean === null ? s.count : s.meanValue} x={L.meanRight} y={y} dy="0.32em" textAnchor="end">
            {L.values[i]}
          </text>
        )}
      </g>
      {/* every row in one colour: a mark before each name tells nothing apart (r10 aesthetic N28) */}
      <RowLabel g={g} y={y} L={L} name={name} count={L.counts[i]} tip={`${g.name}: ${summary}`} color={figure || new Set(props.groups.map(colorOf)).size < 2 ? null : color} faded={faded} />
    </g>
  );
}

/** A row's label: on screen its colour mark, then its name (whole in the tooltip), then its count when the rows say theirs. */
function RowLabel({ g, y, L, name, count, tip, color, faded }: { g: StripGroup; y: number; L: ReturnType<typeof rowsLayout>; name: string; count: string | undefined; tip: string; color: string | null; faded: boolean }) {
  return (
    <g className={clsx(faded && s.fadedLabel)}>
      {color && (
        <text className={s.nameMark} x={L.markW - MARK_EM * L.em} y={y} dy="0.32em" textAnchor="middle" aria-hidden="true">
          <tspan className={s.nameDot} style={{ fill: color }} aria-hidden="true">
            {seriesGlyph(g.series)}
          </tspan>
        </text>
      )}
      <text className={s.name} x={L.markW} y={y} dy="0.32em">
        <title>{tip}</title>
        {name}
      </text>
      {count && (
        <text className={s.count} x={L.countRight} y={y} dy="0.32em" textAnchor="end">
          {count}
        </text>
      )}
    </g>
  );
}

/** A box-and-dots row: the box from the first to the third quartile, the median, the whiskers. */
function RowBox({ g, y, x, color, half }: { g: StripGroup; y: number; x: ScaleLinear<number, number>; color: string; half: number }) {
  const b = boxOf(g.points.filter((p) => !p.aux).map((p) => p.value));
  if (!b) return null;
  const tall = 2 * half;
  return (
    <g className={s.box} style={{ stroke: color }}>
      <line x1={x(b.low)} x2={x(b.q1)} y1={y} y2={y} />
      <line x1={x(b.q3)} x2={x(b.high)} y1={y} y2={y} />
      <rect y={y - half} height={tall} x={x(b.q1)} width={Math.max(1, x(b.q3) - x(b.q1))} />
      <line className={s.median} y1={y - half} y2={y + half} x1={x(b.median)} x2={x(b.median)} />
    </g>
  );
}

/** The bracket joining the compared pair's rows, at the chart's right edge; its label beside it on a figure (`written`), on hover on screen. */
function RowBracket({ a, b, yOf, x, label, written, em }: { a: number; b: number; yOf: (i: number) => number; x: number; label: string; written: boolean; em: number }) {
  if (a < 0 || b < 0) return null;
  const [y1, y2] = [yOf(a), yOf(b)].sort((p, q) => p - q) as [number, number];
  return (
    <g className={s.bracket}>
      <title>{label}</title>
      <path d={`M${x} ${y1}H${x + 0.6 * em}V${y2}H${x}`} />
      {written && (
        <text x={x + 1 * em} y={(y1 + y2) / 2} dy="0.32em">
          {label}
        </text>
      )}
    </g>
  );
}
