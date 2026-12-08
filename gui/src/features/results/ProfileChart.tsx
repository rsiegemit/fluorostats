import { useState, type PointerEvent } from "react";
import { scaleLinear, type ScaleLinear } from "d3-scale";
import { area, line, type Area, type Line } from "d3-shape";
import { fmtNumber } from "@/lib/format";
import { useWidth } from "./hooks";
import { formatTick, nearestPoints, tickDecimals, type ProfileMeasure, type ProfileSeries } from "./summaryModel";
import s from "./charts.module.css";

const H = 300;
const LABEL_W = 104;
const M = { top: 14, right: 16, bottom: 40, left: 60 };

type Pt = ProfileSeries["points"][number];
type Reading = ReturnType<typeof nearestPoints>;

const MEASURE: Record<ProfileMeasure, { axis: string }> = {
  normalized: { axis: "Intensity relative to the surface" },
  bg_subtracted: { axis: "Background-subtracted intensity" },
};

const seriesColor = (i: number) => `var(--series-${(i % 8) + 1})`;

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
  // Direct end labels (up to four conditions), kept only if they do not collide.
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

/** Group mean ± SEM against depth, one line per condition, with a crosshair read-out. */
export function ProfileChart({ series, measure }: { series: ProfileSeries[]; measure: ProfileMeasure }) {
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

  return (
    <div className={s.profile}>
      <ProfileLegend series={series} />
      <div ref={ref} className={s.plot}>
        <svg
          width={w}
          height={H}
          role="img"
          aria-label={`${MEASURE[measure].axis} against depth for ${series.map((sr) => sr.name).join(", ")}`}
        >
          <ProfileAxes geo={geo} w={w} measure={measure} />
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

function ProfileLegend({ series }: { series: ProfileSeries[] }) {
  return (
    <ul className={s.legend} aria-label="Conditions">
      {series.map((sr) => (
        <li key={sr.name}>
          <span className={s.key} style={{ background: seriesColor(sr.series) }} aria-hidden="true" />
          {sr.name}
          <span className={s.legendN}>n = {sr.n}</span>
        </li>
      ))}
      <li className={s.legendNote}>Shaded: ± SEM</li>
    </ul>
  );
}

/** Gridlines, tick labels, the x axis line and both axis titles. */
function ProfileAxes({ geo, w, measure }: { geo: ProfileGeometry; w: number; measure: ProfileMeasure }) {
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
        {MEASURE[measure].axis}
      </text>
    </>
  );
}

/** The ± SEM bands, the mean lines, and the end labels when they fit. */
function ProfileLines({ series, geo }: { series: ProfileSeries[]; geo: ProfileGeometry }) {
  const { x, ends, labelsFit, path, band } = geo;
  return (
    <>
      {series.map((sr) => (
        <path key={`b-${sr.name}`} d={band(sr.points) ?? ""} className={s.band} style={{ fill: seriesColor(sr.series) }} />
      ))}
      {series.map((sr) => (
        <path key={`l-${sr.name}`} d={path(sr.points) ?? ""} className={s.line} style={{ stroke: seriesColor(sr.series) }} />
      ))}
      {labelsFit &&
        ends.map((e) => (
          <g key={`e-${e.sr.name}`}>
            <circle className={s.end} cx={x(e.last.depth)} cy={e.y} r={4} style={{ fill: seriesColor(e.sr.series) }} />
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
            <circle key={r.name} className={s.end} cx={x(r.point.depth)} cy={y(r.point.mean)} r={4} style={{ fill: seriesColor(r.series) }} />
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
              <span className={s.key} style={{ background: seriesColor(r.series) }} />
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
