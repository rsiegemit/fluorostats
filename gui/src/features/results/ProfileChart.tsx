import { samplesText } from "./board/words";
import { useState, type PointerEvent } from "react";
import { scaleLinear, type ScaleLinear } from "d3-scale";
import { area, line, type Area, type Line } from "d3-shape";
import { seriesVar } from "@/lib/color";
import { fmtNumber, fmtPercent } from "@/lib/format";
import { shownUnits } from "@/lib/metrics";
import { withinShare } from "./chartModel";
import { chartWidth, useWidth } from "./hooks";
import { ChartActions } from "./ChartFrame";
import { formatTick, nearestPoints, tickDecimals, withUnit, type ProfileSeries, type ValueFormat } from "./summaryModel";
import s from "./charts.module.css";
import { AXIS, LABEL_GAP, MARK_R, MIN_WIDTH, SWATCH, TICKS, frame } from "./chartMargins";

/** A profile chart's height (px); its skeleton holds the same room while the table loads. */
export const PROFILE_H = 300;
const H = PROFILE_H;
const LABEL_W = 104;
const M = frame(60);
/** The room above the highest value ± SEM, as a share of the range: a band never touches the frame or runs past the top tick. */
const HEADROOM = 0.06;
/** A series of this many points or fewer is a set of values (a sweep's): each is marked, not only joined. */
const MARKED_POINTS = 12;
/** How far below the plot's top edge the reading tooltip sits (px). */
const TOOLTIP_INSET = 8;

type Pt = ProfileSeries["points"][number];
type Reading = ReturnType<typeof nearestPoints>;

/** What the horizontal axis holds: its title, and a position on it in words (the read-out's heading). */
export interface XAxis {
  title: string;
  /** What the axis measures, inside a sentence ("depth"). */
  noun: string;
  read: (x: number) => string;
  /** Tick positions to label (default: about six round numbers). */
  ticks?: number[];
  /** A tick's label (default: the number): a choice's or folder's name at its place. */
  tickText?: (x: number) => string;
  /** The axis's range (default: from 0 to the largest position). */
  domain?: [number, number];
}

const DEPTH_AXIS: XAxis = { title: "Depth below the surface (µm)", noun: "depth", read: (d) => `${fmtNumber(d)} µm deep` };

/** A series' colour: its own (a step of an ordered series), else its condition colour. */
const colorOf = (sr: { series: number; color?: string }) => sr.color ?? seriesVar(sr.series);

/** A legend entry: a colour (condition) and, when lines differ by pattern, the pattern. */
export interface LegendItem {
  name: string;
  series: number;
  /** Its own colour, used instead of `series` (a step of an ordered series). */
  color?: string;
  dash?: string;
  n?: number;
  /** Where the count drops with depth, after the count: "2 reach deeper than 139 µm". */
  drop?: string;
}

interface ProfileGeometry {
  x: ScaleLinear<number, number>;
  y: ScaleLinear<number, number>;
  /** The right edge of the plot area is `w - right`: wider when end labels fit beside the lines. */
  right: number;
  yTicks: number[];
  yDecimals: number;
  /** Each series' last point with its y position, top to bottom. */
  ends: { sr: ProfileSeries; last: Pt; y: number; at: number }[];
  labelsFit: boolean;
  path: Line<Pt>;
  band: Area<Pt>;
  format: ValueFormat;
}

/** `[lo, hi]` with HEADROOM of its span (or of `hi` when flat) above `hi`. */
const withHeadroom = (lo: number, hi: number): [number, number] => [lo, hi + (hi - lo || Math.abs(hi) || 1) * HEADROOM];

/** The lowest a band reaches: a share never below 0 (r10 injection N7); any other measure its mean − SEM. */
const bandLow = (p: Pt, format: ValueFormat) => (format === "percent" ? Math.max(0, p.mean - (p.sem ?? 0)) : p.mean - (p.sem ?? 0));

/** The highest a band reaches: a share never above 100 %, any other measure its mean + SEM. */
const bandHigh = (p: Pt, format: ValueFormat) => (format === "percent" ? Math.min(1, p.mean + (p.sem ?? 0)) : p.mean + (p.sem ?? 0));

/** The value and depth ranges of `series` (the value range from 0, each value ± its SEM, a share's band from 0 to at most 100 %). */
export function profileDomains(series: readonly ProfileSeries[], format: ValueFormat = "number"): Domains {
  const pts = series.flatMap((sr) => sr.points);
  const y = withHeadroom(Math.min(0, ...pts.map((p) => bandLow(p, format))), Math.max(...pts.map((p) => bandHigh(p, format))));
  return {
    y: format === "percent" ? withinShare(y, pts.map((p) => p.mean)) : y,
    x: [0, Math.max(...pts.map((p) => p.depth))],
  };
}

/** Value (y) and depth (x) ranges: shared by small multiples so their panels compare. */
interface Domains {
  y: [number, number];
  x: [number, number];
}

/** The least distance between two end labels' centres (px): a line of the label's text. */
const LABEL_PITCH = 14;

/**
 * End labels sorted top to bottom, each at its line's end (`y`) unless that is within `LABEL_PITCH` of the one above, then
 * just under it (`at`); a stack pushed past the plot's foot moves up as one, so none leaves `[top, bottom]`.
 */
export function endLabels<E extends { y: number }>(ends: readonly E[], [top, bottom]: [number, number]): (E & { at: number })[] {
  const sorted = [...ends].sort((a, b) => a.y - b.y);
  const at: number[] = [];
  sorted.forEach((e, i) => at.push(i === 0 ? Math.max(top, e.y) : Math.max(e.y, at[i - 1]! + LABEL_PITCH)));
  const over = Math.max(0, (at[at.length - 1] ?? bottom) - bottom);
  return sorted.map((e, i) => ({ ...e, at: Math.max(top + i * LABEL_PITCH, at[i]! - over) }));
}

/** The scales, ticks and path generators for a plot `w` px wide. */
function profileGeometry(series: ProfileSeries[], w: number, format: ValueFormat, domains: Domains): ProfileGeometry {
  const y = scaleLinear()
    .domain(domains.y)
    .range([H - M.bottom, M.top])
    .nice();
  const yTicks = y.ticks(TICKS.value);
  const yDecimals = tickDecimals(yTicks, format === "percent" ? 100 : 1);
  // Direct end labels (up to four lines), moved apart where lines end close together, so each line keeps its name even
  // where two run on top of each other (a sweep's conditions: design r3 R3-21)
  const ends = endLabels(
    series
      .map((sr) => ({ sr, last: sr.points[sr.points.length - 1] }))
      .filter((e): e is { sr: ProfileSeries; last: Pt } => !!e.last)
      .map((e) => ({ ...e, y: y(e.last.mean) })),
    [M.top, H - M.bottom],
  );
  const labelsFit = series.length <= 4;
  const right = labelsFit ? LABEL_W : M.right;

  const x = scaleLinear()
    .domain(domains.x)
    .range([M.left, w - right])
    .nice();
  const path = line<Pt>()
    .x((p) => x(p.depth))
    .y((p) => y(p.mean));
  // the band stops at a value of one sample, which has no spread to shade
  const band = area<Pt>()
    .defined((p) => p.n !== 1)
    .x((p) => x(p.depth))
    .y0((p) => y(bandLow(p, format)))
    .y1((p) => y(bandHigh(p, format)));
  return { x, y, right, yTicks, yDecimals, ends, labelsFit, path, band, format };
}

interface ProfileChartProps {
  series: ProfileSeries[];
  /** The vertical axis's title. */
  axis: string;
  /** Replaces the one-entry-per-line legend (e.g. one per condition). */
  legend?: LegendItem[];
  /** The horizontal axis (default: depth below the surface). */
  x?: XAxis;
  /** How the values read ("percent" for shares). */
  format?: ValueFormat;
  /** Fixed value and depth ranges (small multiples share them, and their section says what the shading is once); default: the series' own. */
  domains?: Domains;
}

/** A value on the vertical axis in words, in the chart's format. */
const readValue = (v: number, format: ValueFormat) => (format === "percent" ? fmtPercent(v) : fmtNumber(v));

/**
 * Lines against depth, or another ordered axis (a condition's mean ± SEM, or one stack
 * each), with a crosshair read-out.
 */
export function ProfileChart({ series, axis, legend, x: given = DEPTH_AXIS, format = "number", domains, drops, spread = "SEM" }: ProfileChartProps & { drops?: ReadonlyMap<string, string>; spread?: "SEM" | "SD" }) {
  // a run of files with no pixel size: depth in px, as every unit of its view
  const xAxis: XAxis = { ...given, title: shownUnits(given.title), read: (d) => shownUnits(given.read(d)) };
  const [ref, width] = useWidth<HTMLDivElement>();
  const [depth, setDepth] = useState<number | null>(null);
  const w = chartWidth(width, MIN_WIDTH.chart);
  const pts = series.flatMap((sr) => sr.points);
  if (pts.length === 0) return <p className={s.noData}>The profiles have no values to draw.</p>;

  const own = domains ?? profileDomains(series, format);
  const geo = profileGeometry(series, w, format, xAxis.domain ? { ...own, x: xAxis.domain } : own);
  const { x, right } = geo;
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setDepth(x.invert(e.clientX - box.left + M.left));
  };
  const read = depth === null ? [] : nearestPoints(series, depth);
  const at = read.find((r) => r.point)?.point?.depth ?? null;
  // a small multiple leaves "± SEM" to its section, which says it once
  const banded = !domains && pts.some((p) => p.sem !== null);
  const items = legend ?? series.map((sr) => ({ name: sr.name, series: sr.series, color: sr.color, dash: sr.dash, n: sr.n, drop: drops?.get(sr.name) }));
  // a small multiple is saved with its set (its section's SVG / PNG), named by its legend
  const multiple = domains ? items.map((it) => (it.n === undefined ? it.name : `${it.name}, ${samplesText(it.n)}`)).join("; ") : undefined;

  return (
    <div className={s.profile} data-chart="" data-multiple={multiple}>
      <div className={s.head}>
        <ProfileLegend items={items} banded={banded} spread={spread} />
        {!domains && <ChartActions title={`${axis} against ${xAxis.noun}`} />}
      </div>
      <div ref={ref} className={s.plot}>
        <svg width={w} height={H} role="img" aria-label={`${axis} against ${xAxis.noun} for ${series.map((sr) => sr.name).join(", ")}`}>
          <ProfileAxes geo={geo} w={w} axis={axis} xAxis={xAxis} />
          <ProfileLines series={series} geo={geo} />
          {at !== null && <ProfileCrosshair geo={geo} at={at} read={read} />}
          <rect
            className={s.overlay}
            x={M.left}
            y={M.top}
            width={Math.max(0, w - right - M.left)}
            height={H - M.top - M.bottom}
            onPointerMove={onMove}
            onPointerLeave={() => setDepth(null)}
          />
        </svg>
        {at !== null && <ProfileTooltip left={x(at)} heading={xAxis.read(at)} read={read} format={format} />}
      </div>
    </div>
  );
}

/** A legend key: the line's pattern in its colour when it has one, else a colour square; series −1 is a neutral (pattern-only) key. */
function LegendKey({ series, color: own, dash }: { series: number; color?: string; dash?: string }) {
  const color = series < 0 ? "var(--ink-2)" : colorOf({ series, color: own });
  if (dash === undefined) return <span className={s.key} style={{ background: color }} aria-hidden="true" />;
  return (
    <svg width={SWATCH.line.w} height={SWATCH.line.h} aria-hidden="true">
      <line x1={1} x2={SWATCH.line.w - 1} y1={SWATCH.line.h / 2} y2={SWATCH.line.h / 2} className={s.line} style={{ stroke: color }} strokeDasharray={dash} />
    </svg>
  );
}

function ProfileLegend({ items, banded, spread }: { items: LegendItem[]; banded: boolean; spread: "SEM" | "SD" }) {
  return (
    <ul className={s.legend} aria-label="Legend">
      {items.map((it) => (
        <li key={it.name}>
          <LegendKey series={it.series} color={it.color} dash={it.dash} />
          {it.name}
          {it.n !== undefined && <span className={s.legendN}>{it.drop ? `${samplesText(it.n)} → ${it.drop}` : samplesText(it.n)}</span>}
        </li>
      ))}
      {/* the band each point's `sem` draws: its SEM, or its SD by the small-sample rule (a sweep: `sweepSpread`) */}
      {banded && <li className={s.legendNote}>Shaded: ± {spread}</li>}
    </ul>
  );
}

/** Gridlines, tick labels, the x axis line and both axis titles. */
function ProfileAxes({ geo, w, axis, xAxis }: { geo: ProfileGeometry; w: number; axis: string; xAxis: XAxis }) {
  const { x, y, right, yTicks, yDecimals, format } = geo;
  return (
    <>
      {yTicks.map((t) => (
        <g key={`y${t}`}>
          <line className={s.grid} x1={M.left} x2={w - right} y1={y(t)} y2={y(t)} />
          <text className={s.tick} x={M.left - AXIS.yLabelGap} y={y(t)} dy="0.32em" textAnchor="end">
            {formatTick(t, format, yDecimals)}
          </text>
        </g>
      ))}
      {(xAxis.ticks ?? x.ticks(TICKS.along)).map((t) => (
        <text key={`x${t}`} className={s.tick} x={x(t)} y={H - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
          {xAxis.tickText ? xAxis.tickText(t) : fmtNumber(t)}
        </text>
      ))}
      <line className={s.axis} x1={M.left} x2={w - right} y1={H - M.bottom} y2={H - M.bottom} />
      <text className={s.axisLabel} x={(M.left + w - right) / 2} y={H - AXIS.titleInset} textAnchor="middle">
        {xAxis.title}
      </text>
      <text className={s.axisLabel} transform={`translate(${AXIS.yTitleX} ${(M.top + H - M.bottom) / 2}) rotate(-90)`} textAnchor="middle">
        {withUnit(axis, format)}
      </text>
    </>
  );
}

/** The ± SEM bands, the lines, and the end labels when they fit. */
function ProfileLines({ series, geo }: { series: ProfileSeries[]; geo: ProfileGeometry }) {
  const { x, ends, labelsFit, path, band } = geo;
  return (
    <>
      {series.map(
        (sr) =>
          sr.points.some((p) => p.sem !== null) && (
            <path key={`b-${sr.name}`} d={band(sr.points) ?? ""} className={s.band} style={{ fill: colorOf(sr) }} />
          ),
      )}
      {series.map((sr) => (
        <path
          key={`l-${sr.name}`}
          d={path(sr.points) ?? ""}
          className={s.line}
          style={{ stroke: colorOf(sr) }}
          strokeDasharray={sr.dash || undefined}
        />
      ))}
      {series.map(
        (sr) =>
          sr.points.length <= MARKED_POINTS &&
          // a value of one sample is hollow: no mean of several, no band (r10 walk-5 P22)
          sr.points.map((p) =>
            p.n === 1 ? (
              <circle key={`m-${sr.name}-${p.depth}`} data-value-mark="" data-one="" className={s.hollowMark} cx={x(p.depth)} cy={geo.y(p.mean)} r={MARK_R.point} style={{ stroke: colorOf(sr) }} />
            ) : (
              <circle key={`m-${sr.name}-${p.depth}`} data-value-mark="" className={s.end} cx={x(p.depth)} cy={geo.y(p.mean)} r={MARK_R.point} style={{ fill: colorOf(sr) }} />
            ),
          ),
      )}
      {labelsFit &&
        ends.map((e) => (
          <g key={`e-${e.sr.name}`}>
            <circle className={s.end} cx={x(e.last.depth)} cy={e.y} r={MARK_R.point} style={{ fill: colorOf(e.sr) }} />
            <text className={s.endLabel} x={x(e.last.depth) + MARK_R.point + LABEL_GAP} y={e.at} dy="0.32em">
              {e.sr.name.length > 14 ? `${e.sr.name.slice(0, 13)}…` : e.sr.name}
            </text>
          </g>
        ))}
    </>
  );
}

function ProfileCrosshair({ geo, at, read }: { geo: ProfileGeometry; at: number; read: Reading }) {
  const { x, y } = geo;
  return (
    <g pointerEvents="none">
      <line className={s.crosshair} x1={x(at)} x2={x(at)} y1={M.top} y2={H - M.bottom} />
      {read.map(
        (r) =>
          r.point && (
            <circle key={r.name} className={s.end} cx={x(r.point.depth)} cy={y(r.point.mean)} r={MARK_R.point} style={{ fill: colorOf(r) }} />
          ),
      )}
    </g>
  );
}

function ProfileTooltip({ left, heading, read, format }: { left: number; heading: string; read: Reading; format: ValueFormat }) {
  return (
    <div className={s.tooltip} style={{ left, top: M.top + TOOLTIP_INSET }} role="presentation">
      <strong>{heading}</strong>
      {read.map(
        (r) =>
          r.point && (
            <span key={r.name} className={s.tipRow}>
              <span className={s.key} style={{ background: colorOf(r) }} />
              <span className={s.tipName}>{r.name}</span>
              <span className={s.tipValue}>
                {readValue(r.point.mean, format)}
                {r.point.sem !== null ? ` ± ${readValue(r.point.sem, format)}` : ""}
              </span>
            </span>
          ),
      )}
    </div>
  );
}
