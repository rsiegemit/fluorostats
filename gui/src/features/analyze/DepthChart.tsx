import { useMemo } from "react";
import { fmtNumber } from "@/lib/format";
import { DepthChartAxes } from "./DepthChartAxes";
import { DepthChartLegend } from "./DepthChartLegend";
import { DepthChartCrosshair, DepthChartTip } from "./DepthChartReadout";
import { depthChartModel, type ChartBox, type Point } from "./depthGeometry";
import { useDepthHover } from "./useDepthHover";
import s from "./Results.module.css";

const BOX: ChartBox = { width: 316, height: 196, margin: { top: 10, right: 10, bottom: 34, left: 38 } };

/** Normalised intensity against depth below the surface, with the fitted exponential. */
export function DepthChart({ points }: { points: Point[] }) {
  const m = useMemo(() => depthChartModel(points, BOX), [points]);
  const { svg, point, handlers } = useDepthHover(points, m.x, BOX.width);

  return (
    <figure className={s.chart}>
      <DepthChartLegend hasFit={m.fitPath !== null} />
      <div className={s.plot}>
        <svg
          ref={svg}
          viewBox={`0 0 ${BOX.width} ${BOX.height}`}
          className={s.svg}
          role="img"
          tabIndex={0}
          aria-label={`Intensity against depth, ${points.length} slices to ${fmtNumber(points[points.length - 1]?.depth)} µm. Use the arrow keys to read values.`}
          {...handlers}
        >
          <DepthChartAxes m={m} box={BOX} />
          {m.fitPath && <path d={m.fitPath} className={s.fitLine} />}
          <path d={m.measuredPath} className={s.measuredLine} />
          {point && <DepthChartCrosshair m={m} box={BOX} point={point} />}
        </svg>
        {point && <DepthChartTip m={m} box={BOX} point={point} />}
      </div>
      <figcaption className={s.srOnly}>Normalised intensity (1 = mean of the top slices) against depth below the gel surface.</figcaption>
    </figure>
  );
}
