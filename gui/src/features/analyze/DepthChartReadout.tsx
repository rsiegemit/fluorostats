import { fmtNumber } from "@/lib/format";
import type { ChartBox, DepthChartModel, Point } from "./depthGeometry";
import { LineSwatch } from "./DepthChartLegend";
import { MARK_R } from "@/features/results/chartMargins";
import s from "./Results.module.css";

/** Inside the chart's SVG: the vertical guide at a sample and a dot on each curve. */
export function DepthChartCrosshair({ m, box, point }: { m: DepthChartModel; box: ChartBox; point: Point }) {
  const { margin, height } = box;
  return (
    <g>
      <line x1={m.x(point.depth)} x2={m.x(point.depth)} y1={margin.top} y2={height - margin.bottom} className={s.crosshair} />
      {point.measured !== null && <circle cx={m.x(point.depth)} cy={m.y(point.measured)} r={MARK_R.point} className={s.dotMeasured} />}
      {point.fit !== null && <circle cx={m.x(point.depth)} cy={m.y(point.fit)} r={MARK_R.point} className={s.dotFit} />}
    </g>
  );
}

/** The values at a sample in words, as the chart's slider value and its spoken readout give them. */
export const readoutText = (point: Point) =>
  [`${fmtNumber(point.depth)} µm deep`, `${fmtNumber(point.measured, 3)} measured`, ...(point.fit !== null ? [`${fmtNumber(point.fit, 3)} fit`] : [])].join(", ");

/** Beside the chart (for the eye; the chart's value and readout say it in words): the values at a sample, on whichever side of it has room. */
export function DepthChartTip({ m, box, point }: { m: DepthChartModel; box: ChartBox; point: Point }) {
  const tipLeft = m.x(point.depth) > box.width / 2;
  return (
    <div className={s.tip} style={{ left: `${(m.x(point.depth) / box.width) * 100}%`, transform: tipLeft ? "translateX(calc(-100% - var(--space-3)))" : "translateX(var(--space-3))" }} aria-hidden>
      <div className={s.tipHead}>{fmtNumber(point.depth)} µm deep</div>
      <div className={s.tipRow}>
        <LineSwatch width={12} series="measured" hidden />
        <strong>{fmtNumber(point.measured, 3)}</strong> measured
      </div>
      {point.fit !== null && (
        <div className={s.tipRow}>
          <LineSwatch width={12} series="fit" hidden />
          <strong>{fmtNumber(point.fit, 3)}</strong> fit
        </div>
      )}
    </div>
  );
}
