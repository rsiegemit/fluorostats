import { useState, type PointerEvent } from "react";
import { scaleLinear, type ScaleLinear } from "d3-scale";
import { area, line, type Area, type Line } from "d3-shape";
import { seriesVar } from "@/lib/color";
import { fmtNumber } from "@/lib/format";
import { useWidth } from "./hooks";
import { formatTick, nearestPoints, tickDecimals, type ProfileSeries } from "./summaryModel";
import s from "./charts.module.css";

const H = 300;
const LABEL_W = 104;
const M = { top: 14, right: 16, bottom: 40, left: 60 };

type Pt = ProfileSeries["points"][number];
type Reading = ReturnType<typeof nearestPoints>;

/** A legend entry: a colour (condition) and, when lines differ by pattern, the pattern. */
export interface LegendItem {
  name: string;
  series: number;
  dash?: string;
  n?: number;
}

interface ProfileGeometry {
  x: ScaleLinear<number, number>;
  y: ScaleLinear<number, number>;
  /** The right edge of the plot area is `w - right`: wider when end labels fit beside the lines. */
  right: number;
  yTicks: number[];
  yDecimals: number;
  /** Each series' last point with its y position, top to bottom. */
  ends: { sr: ProfileSeries; last: Pt; y: number }[];
  labelsFit: boolean;
  path: Line<Pt>;
  band: Area<Pt>;
}

/** The scales, ticks and path generators for a plot `w` px wide. */
function profileGeometry(series: ProfileSeries[], pts: Pt[], w: number): ProfileGeometry {
  const y = scaleLinear()
    .domain([Math.min(0, ...pts.map((p) => p.mean - (p.sem ?? 0))), Math.max(...pts.map((p) => p.mean + (p.sem ?? 0)))])
    .range([H - M.bottom, M.top])
    .nice();
  const yTicks = y.ticks(5);
  const yDecimals = tickDecimals(yTicks);
  // Direct end labels (up to four lines), kept only if they do not collide.
  const ends = series
    .map((sr) => ({ sr, last: sr.points[sr.points.length - 1] }))
    .filter((e): e is { sr: ProfileSeries; last: Pt } => !!e.last)
    .map((e) => ({ ...e, y: y(e.last.mean) }))
    .sort((a, b) => a.y - b.y);
  const labelsFit = series.length <= 4 && ends.every((e, i) => i === 0 || e.y - ends[i - 1]!.y >= 14);
  const right = labelsFit ? LABEL_W : M.right;

  const x = scaleLinear()
    .domain([0, Math.max(...pts.map((p) => p.depth))])
    .range([M.left, w - right])
    .nice();
  const path = line<Pt>()
    .x((p) => x(p.depth))
    .y((p) => y(p.mean));
  const band = area<Pt>()
    .x((p) => x(p.depth))
    .y0((p) => y(p.mean - (p.sem ?? 0)))
    .y1((p) => y(p.mean + (p.sem ?? 0)));
  return { x, y, right, yTicks, yDecimals, ends, labelsFit, path, band };
}

/**
 * Lines against depth (a condition's mean ± SEM, or one stack each), with a crosshair
 * read-out. `legend` replaces the one-entry-per-line legend (e.g. one per condition).
 */
export function ProfileChart({ series, axis, legend }: { series: ProfileSeries[]; axis: string; legend?: LegendItem[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [depth, setDepth] = useState<number | null>(null);
  const w = Math.max(width, 320);
  const pts = series.flatMap((sr) => sr.points);
  if (pts.length === 0) return <p className={s.noData}>The depth profiles have no values to draw.</p>;

  const geo = profileGeometry(series, pts, w);
  const { x, right } = geo;
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setDepth(x.invert(e.clientX - box.left + M.left));
  };
  const read = depth === null ? [] : nearestPoints(series, depth);
  const at = read.find((r) => r.point)?.point?.depth ?? null;
  const banded = pts.some((p) => p.sem !== null);

  return (
    <div className={s.profile}>
      <ProfileLegend items={legend ?? series.map((sr) => ({ name: sr.name, series: sr.series, dash: sr.dash, n: sr.n }))} banded={banded} />
      <div ref={ref} className={s.plot}>
        <svg width={w} height={H} role="img" aria-label={`${axis} against depth for ${series.map((sr) => sr.name).join(", ")}`}>
          <ProfileAxes geo={geo} w={w} axis={axis} />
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
        {at !== null && <ProfileTooltip left={x(at)} at={at} read={read} />}
      </div>
    </div>
  );
}

/** A legend key: the line's pattern in its colour when it has one, else a colour square; series −1 is a neutral (pattern-only) key. */
function LegendKey({ series, dash }: { series: number; dash?: string }) {
  const color = series < 0 ? "var(--text-2)" : seriesVar(series);
  if (dash === undefined) return <span className={s.key} style={{ background: color }} aria-hidden="true" />;
  return (
    <svg width={22} height={10} aria-hidden="true">
      <line x1={1} x2={21} y1={5} y2={5} className={s.line} style={{ stroke: color }} strokeDasharray={dash} />
    </svg>
  );
}

function ProfileLegend({ items, banded }: { items: LegendItem[]; banded: boolean }) {
  return (
    <ul className={s.legend} aria-label="Legend">
      {items.map((it) => (
        <li key={it.name}>
          <LegendKey series={it.series} dash={it.dash} />
          {it.name}
          {it.n !== undefined && <span className={s.legendN}>n = {it.n}</span>}
        </li>
      ))}
      {banded && <li className={s.legendNote}>Shaded: ± SEM</li>}
    </ul>
  );
}

/** Gridlines, tick labels, the x axis line and both axis titles. */
function ProfileAxes({ geo, w, axis }: { geo: ProfileGeometry; w: number; axis: string }) {
  const { x, y, right, yTicks, yDecimals } = geo;
  return (
    <>
      {yTicks.map((t) => (
        <g key={`y${t}`}>
          <line className={s.grid} x1={M.left} x2={w - right} y1={y(t)} y2={y(t)} />
          <text className={s.tick} x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
            {formatTick(t, "number", yDecimals)}
          </text>
        </g>
      ))}
      {x.ticks(6).map((t) => (
        <text key={`x${t}`} className={s.tick} x={x(t)} y={H - M.bottom + 16} textAnchor="middle">
          {fmtNumber(t)}
        </text>
      ))}
      <line className={s.axis} x1={M.left} x2={w - right} y1={H - M.bottom} y2={H - M.bottom} />
      <text className={s.axisLabel} x={(M.left + w - right) / 2} y={H - 6} textAnchor="middle">
        Depth below the surface (µm)
      </text>
      <text className={s.axisLabel} transform={`translate(14 ${(M.top + H - M.bottom) / 2}) rotate(-90)`} textAnchor="middle">
        {axis}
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
            <path key={`b-${sr.name}`} d={band(sr.points) ?? ""} className={s.band} style={{ fill: seriesVar(sr.series) }} />
          ),
      )}
      {series.map((sr) => (
        <path
          key={`l-${sr.name}`}
          d={path(sr.points) ?? ""}
          className={s.line}
          style={{ stroke: seriesVar(sr.series) }}
          strokeDasharray={sr.dash || undefined}
        />
      ))}
      {labelsFit &&
        ends.map((e) => (
          <g key={`e-${e.sr.name}`}>
            <circle className={s.end} cx={x(e.last.depth)} cy={e.y} r={4} style={{ fill: seriesVar(e.sr.series) }} />
            <text className={s.endLabel} x={x(e.last.depth) + 9} y={e.y} dy="0.32em">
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
            <circle key={r.name} className={s.end} cx={x(r.point.depth)} cy={y(r.point.mean)} r={4} style={{ fill: seriesVar(r.series) }} />
          ),
      )}
    </g>
  );
}

function ProfileTooltip({ left, at, read }: { left: number; at: number; read: Reading }) {
  return (
    <div className={s.tooltip} style={{ left, top: M.top + 8 }} role="presentation">
      <strong>{fmtNumber(at)} µm deep</strong>
      {read.map(
        (r) =>
          r.point && (
            <span key={r.name} className={s.tipRow}>
              <span className={s.key} style={{ background: seriesVar(r.series) }} />
              <span className={s.tipName}>{r.name}</span>
              <span className={s.tipValue}>
                {fmtNumber(r.point.mean)}
                {r.point.sem !== null ? ` ± ${fmtNumber(r.point.sem)}` : ""}
              </span>
            </span>
          ),
      )}
    </div>
  );
}
