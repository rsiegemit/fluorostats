import { fmtNumber } from "@/lib/format";
import type { ChartBox, DepthChartModel } from "./depthGeometry";
import s from "./Results.module.css";

/** The depth chart's grid lines, tick labels and axis title. */
export function DepthChartAxes({ m, box }: { m: DepthChartModel; box: ChartBox }) {
  const { margin, width, height } = box;
  return (
    <>
      {m.yTicks.map((t) => (
        <g key={`y${t}`}>
          <line x1={margin.left} x2={width - margin.right} y1={m.y(t)} y2={m.y(t)} className={t === 0 ? s.baseline : s.grid} />
          <text x={margin.left - 6} y={m.y(t)} className={s.tickY}>
            {fmtNumber(t, 2)}
          </text>
        </g>
      ))}
      {m.xTicks.map((t) => (
        <text key={`x${t}`} x={m.x(t)} y={height - margin.bottom + 14} className={s.tickX}>
          {fmtNumber(t, 0)}
        </text>
      ))}
      <text x={(margin.left + width - margin.right) / 2} y={height - 4} className={s.axisTitle}>
        Depth below surface (µm)
      </text>
    </>
  );
}
