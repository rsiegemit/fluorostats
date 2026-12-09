import { useState } from "react";
import clsx from "clsx";
import type { ScaleLinear } from "d3-scale";

import { useWidth } from "../hooks";
import { jitter, type MetricSpec, type StripGroup, type StripPoint } from "../summaryModel";
import type { Pair } from "./compare";
import { bareValue, boxOf, colorOf, countText, dotScales, tickText, type Margins } from "./dotScales";
import { DotTip, type Tip } from "./DotTip";
import { valueText } from "./words";
import s from "./JournalDots.module.css";

export interface DotOptions {
  kind: "dots" | "box";
  dots: boolean;
  values: boolean;
  counts: boolean;
}

const SCREEN: DotOptions = { kind: "dots", dots: true, values: true, counts: true };
const R = 4.6;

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
  /** An exported figure: light paper, an axis line, a y-axis title, no pointer. */
  figure?: { axisTitle: string; fontPx: number } | null;
  /** The stack file of a sample, when it can be opened in Explore. */
  stackOf?: (label: string) => string | undefined;
  onOpen?: (path: string) => void;
}

/** The journal dot chart: one column per condition, every sample a dot, the mean a bar with its value, direct labels under the axis. */
export function JournalDots(props: Props) {
  const { metric, groups, height, pair = null, bracket = null, options = SCREEN, figure = null } = props;
  const [ref, measured] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const w = props.width ?? Math.max(measured, 260);
  const em = figure ? figure.fontPx : 11; // label spacing follows the text size
  const m: Margins = { top: pair ? 3 * em : 14, right: 12, bottom: (options.counts ? 4 : 2.6) * em, left: figure ? 5.2 * em + 4 : 44 };
  const all = groups.flatMap((g) => g.points);
  if (all.length === 0) return <p className={s.none}>No sample has a value for this measure.</p>;
  const sc = dotScales(groups, metric.format, w, height, m);
  const describe = groups.map((g) => `${g.name}: mean ${valueText(g.mean, metric)}, n = ${g.n}`).join("; ");
  const faded = (name: string) => !!pair && name !== pair.a && name !== pair.b;
  return (
    <div ref={ref} className={clsx(s.wrap, figure && s.figure)} style={figure ? { fontSize: figure.fontPx } : undefined} onMouseLeave={() => setTip((t) => (t?.pinned ? t : null))}>
      <svg width={w} height={height} role="img" aria-label={`${metric.label}. ${describe}`} onClick={(e) => e.target === e.currentTarget && setTip(null)}>
        <Axis sc={sc} w={w} m={m} format={metric.format} figure={figure} height={height} />
        {groups.map((g) => (
          <Column key={g.name} g={g} sc={sc} m={m} em={em} h={height} metric={metric} options={options} control={g.name === props.control} faded={faded(g.name)} pointer={!figure} onTip={setTip} />
        ))}
        {pair && bracket !== null && <Bracket pair={pair} sc={sc} label={bracket} />}
      </svg>
      {tip && <DotTip tip={tip} metric={metric} path={props.stackOf?.(tip.point.label)} onOpen={props.onOpen} onClose={() => setTip(null)} />}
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

/** Gridlines and ticks; on a figure also the y-axis line and its title. */
function Axis({ sc, w, m, format, figure, height }: AxisProps) {
  const [y0, y1] = [height - m.bottom, m.top];
  return (
    <g>
      {sc.ticks.map((t) => (
        <g key={t}>
          <line className={s.grid} x1={m.left} x2={w - m.right} y1={sc.y(t)} y2={sc.y(t)} />
          {figure && <line className={s.axis} x1={m.left - 4} x2={m.left} y1={sc.y(t)} y2={sc.y(t)} />}
          <text className={s.tick} x={m.left - 10} y={sc.y(t)} dy="0.32em" textAnchor="end">
            {tickText(t, format, sc.decimals)}
          </text>
        </g>
      ))}
      {figure && (
        <>
          <line className={s.axis} x1={m.left} x2={m.left} y1={y0} y2={y1} />
          <text className={s.axisTitle} transform={`translate(14 ${(y0 + y1) / 2}) rotate(-90)`} textAnchor="middle">
            {figure.axisTitle}
          </text>
        </>
      )}
    </g>
  );
}

interface ColumnProps {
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
function Column({ g, sc, m, em, h, metric, options, control, faded, pointer, onTip }: ColumnProps) {
  const band = sc.x.bandwidth();
  const cx = (sc.x(g.name) ?? 0) + band * 0.45;
  const color = colorOf(g);
  const offsets = jitter(
    g.points.map((p) => sc.y(p.value)),
    R,
    Math.max(0, Math.min(14, band * 0.18)),
  );
  return (
    <g>
      <g className={clsx(faded && s.faded)}>
        {options.kind === "box" && <Box g={g} cx={cx} y={sc.y} color={color} />}
        {options.dots &&
          g.points.map((p, i) => <Dot key={`${p.label}-${i}`} p={p} x={cx + (offsets[i] ?? 0)} y={sc.y(p.value)} color={color} group={g.name} metric={metric} pointer={pointer} onTip={onTip} />)}
        {options.kind === "dots" && g.mean !== null && <MeanBar mean={g.mean} cx={cx} y={sc.y} format={metric.format} written={options.values} />}
      </g>
      <g className={clsx(faded && s.fadedLabel)}>
        {/* the name in ink, on screen with its colour as a dot before it (coloured text is harder to read);
            an exported figure has none: there the column's place already says the condition */}
        <text className={s.name} x={cx} y={h - m.bottom + 1.8 * em} textAnchor="middle">
          {pointer && (
            <tspan className={s.nameDot} style={{ fill: color }}>
              ●
            </tspan>
          )}
          <tspan dx={pointer ? "0.35em" : undefined}>{g.name}</tspan>
        </text>
        {options.counts && (
          <text className={s.count} x={cx} y={h - m.bottom + 3.2 * em} textAnchor="middle">
            {countText(g, control)}
          </text>
        )}
      </g>
    </g>
  );
}

function MeanBar({ mean, cx, y, format, written }: { mean: number; cx: number; y: ScaleLinear<number, number>; format: MetricSpec["format"]; written: boolean }) {
  return (
    <g>
      <line className={s.mean} x1={cx - 20} x2={cx + 20} y1={y(mean)} y2={y(mean)} />
      {written && (
        <text className={s.meanValue} x={cx + 26} y={y(mean)} dy="0.32em">
          {bareValue(mean, format)}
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
      <rect x={cx - 16} width={32} y={y(b.q3)} height={Math.max(1, y(b.q1) - y(b.q3))} />
      <line className={s.median} x1={cx - 16} x2={cx + 16} y1={y(b.median)} y2={y(b.median)} />
    </g>
  );
}

interface DotProps {
  p: StripPoint;
  x: number;
  y: number;
  color: string;
  group: string;
  metric: MetricSpec;
  pointer: boolean;
  onTip: (t: Tip | null) => void;
}

/** A sample: filled, or open for an extra field; on screen a focusable target that opens its tooltip. */
function Dot({ p, x, y, color, group, metric, pointer, onTip }: DotProps) {
  const tip = (pinned: boolean) => onTip({ x, y, group, point: p, pinned });
  return (
    <g>
      <circle className={p.aux ? s.dotAux : s.dot} cx={x} cy={y} r={R} style={p.aux ? { stroke: color } : { fill: color }} />
      {pointer && (
        <circle
          className={s.hit}
          cx={x}
          cy={y}
          r={9}
          role="button"
          tabIndex={0}
          aria-label={`${p.label}, ${group}${p.aux ? ", extra field" : ""}: ${valueText(p.value, metric)}`}
          onMouseEnter={() => tip(false)}
          onFocus={() => tip(false)}
          onClick={() => tip(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              tip(true);
            }
          }}
          data-export="skip"
        />
      )}
    </g>
  );
}

/** The bracket joining the compared pair, its label above. */
function Bracket({ pair, sc, label }: { pair: Pair; sc: ReturnType<typeof dotScales>; label: string }) {
  const at = (name: string) => (sc.x(name) ?? 0) + sc.x.bandwidth() * 0.45;
  const [x1, x2] = [at(pair.a), at(pair.b)].sort((a, b) => a - b) as [number, number];
  const top = sc.y.range()[1]! - 12;
  return (
    <g className={s.bracket}>
      <path d={`M${x1} ${top + 10}V${top}H${x2}V${top + 10}`} />
      <text x={(x1 + x2) / 2} y={top - 7} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

