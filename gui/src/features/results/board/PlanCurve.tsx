import { scaleLinear } from "d3-scale";
import { curveStepAfter, line } from "d3-shape";
import { chartWidth, useWidth } from "../hooks";
import { neededN, type CurvePoint } from "./plan";
import s from "./PlanCurve.module.css";
import { AXIS, GRID, LABEL_GAP, MARK_R, MIN_WIDTH, frame } from "../chartMargins";

// room right of the curve for the target's label
const M = frame(44, { right: 11 * GRID });
/** The answer's words, right of and below its mark (px). */
const ANSWER_LABEL = { dx: 12, dy: 22 } as const;

/** The simulated chances as a step line through each size's point. */
export const stepPath = (points: CurvePoint[], x: (n: number) => number, y: (p: number) => number) =>
  line<CurvePoint>()
    .x((p) => x(p.n))
    .y((p) => y(p.power))
    .curve(curveStepAfter)(points) ?? "";

/** The chance of a clear result against samples per condition: the curve, the chosen chance dashed, and the answer marked. */
export function PlanCurve({ points, target, height }: { points: CurvePoint[]; target: number; height: number }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const w = chartWidth(measured, MIN_WIDTH.plan);
  const ns = points.map((p) => p.n);
  const x = scaleLinear()
    .domain([Math.min(...ns), Math.max(...ns)])
    .range([M.left, w - M.right]);
  const y = scaleLinear().domain([0, 1]).range([height - M.bottom, M.top]);
  const answer = neededN(points, target);
  // the answer is marked where the curve is at that size (at or above the target), never on the target line off the curve
  const reached = points.find((p) => p.n === answer)?.power ?? target;
  const pct = (v: number) => `${Math.round(v * 100)}\u00a0%`;
  const label = `Chance of a clear result against samples per condition: ${points.map((p) => `${p.n}: ${pct(p.power)}`).join(", ")}`;
  return (
    <div ref={ref} className={s.wrap}>
      <svg width={w} height={height} role="img" aria-label={label}>
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => (
          <g key={t}>
            <line className={s.grid} x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} />
            <text className={s.tick} x={M.left - AXIS.yLabelGap} y={y(t)} dy="0.32em" textAnchor="end">
              {t === 1 ? "100\u00a0%" : Math.round(t * 100)}
            </text>
          </g>
        ))}
        {ns.map((n) => (
          <text key={n} className={s.tick} x={x(n)} y={height - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
            {n}
          </text>
        ))}
        <text className={s.axisTitle} x={(M.left + w - M.right) / 2} y={height - AXIS.titleInset} textAnchor="middle">
          samples per condition
        </text>
        <line className={s.target} x1={M.left} x2={w - M.right} y1={y(target)} y2={y(target)} />
        <text className={s.targetLabel} x={w - M.right + LABEL_GAP} y={y(target)} dy="0.32em">
          {pct(target)}
        </text>
        {/* sample sizes are whole numbers: the chance holds from one size to the next, so steps, not a slope between them */}
        <path className={s.curve} d={stepPath(points, x, y)} />
        {points.map((p) => (
          <circle key={p.n} className={s.point} cx={x(p.n)} cy={y(p.power)} r={MARK_R.step} />
        ))}
        {answer !== null && (
          <g className={s.answer}>
            <line x1={x(answer)} x2={x(answer)} y1={y(reached)} y2={height - M.bottom} />
            <circle cx={x(answer)} cy={y(reached)} r={MARK_R.answer} />
            <text x={x(answer) + ANSWER_LABEL.dx} y={y(reached) + ANSWER_LABEL.dy}>
              {answer} per condition
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
