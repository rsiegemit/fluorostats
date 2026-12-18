import { useMemo } from "react";
import { fmtSig } from "@/lib/format";
import { frame } from "@/features/results/chartMargins";
import { DepthChartAxes } from "./DepthChartAxes";
import { DepthChartLegend } from "./DepthChartLegend";
import { DepthChartCrosshair, DepthChartTip, readoutText } from "./DepthChartReadout";
import { depthChartModel, type ChartBox, type Point } from "./depthGeometry";
import { useDepthHover } from "./useDepthHover";
import s from "./Results.module.css";

/** The y tick labels' gutter (px): "1.0" and "0.25" at the small tick size. */
const Y_GUTTER = 38;
const BOX: ChartBox = { width: 316, height: 196, margin: frame(Y_GUTTER) };

/** What the profile is normalised to (`n_surface`, the slices at the surface averaged), as Methods says it:
    "mean of the first 3 slices", "first slice", or "mean of the first slices" when the number is not known. */
const normalisedTo = (nSurface: number | null | undefined) =>
  nSurface === 1 ? "first slice" : `mean of the first ${typeof nSurface === "number" && nSurface > 1 ? `${nSurface} ` : ""}slices`;

/** The surface slices a profile is normalised to on a stack of `slices`: `nSurface`, or one fewer than the stack has
    when it has no more, so a depth beyond the reference remains (as the engine and Methods take it: r15 ood L8). */
export const surfaceSlicesUsed = (nSurface: number | null | undefined, slices: number | null | undefined) =>
  typeof nSurface !== "number" || typeof slices !== "number" || slices > nSurface ? nSurface : Math.max(1, slices - 1);

/** Normalised intensity against depth below the surface, with the fitted exponential; 1 is the mean of the first
    `nSurface` slices. */
export function DepthChart({ points, nSurface }: { points: Point[]; nSurface?: number | null }) {
  const m = useMemo(() => depthChartModel(points, BOX), [points]);
  const { svg, index, point, handlers } = useDepthHover(points, m.x, BOX.width);

  return (
    <figure className={s.chart}>
      <DepthChartLegend hasFit={m.fitPath !== null} unit={`Intensity, ${normalisedTo(nSurface)} = 1`} />
      <div className={s.plot}>
        <svg
          ref={svg}
          viewBox={`0 0 ${BOX.width} ${BOX.height}`}
          className={s.svg}
          // it takes focus and the arrow keys: a slider over the slices, its value the readout in words
          role="slider"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={Math.max(points.length - 1, 0)}
          aria-valuenow={index ?? 0}
          aria-valuetext={point ? readoutText(point) : "No slice read yet"}
          aria-label={`Intensity against depth, ${points.length} slices to ${fmtSig(points[points.length - 1]?.depth ?? 0)} µm. Use the arrow keys to read values.`}
          {...handlers}
        >
          <DepthChartAxes m={m} box={BOX} />
          {m.fitPath && <path d={m.fitPath} className={s.fitLine} />}
          <path d={m.measuredPath} className={s.measuredLine} />
          {point && <DepthChartCrosshair m={m} box={BOX} point={point} />}
        </svg>
        {point && <DepthChartTip m={m} box={BOX} point={point} />}
        {/* mounted from the start, so the first value read is spoken */}
        <div role="status" className={s.srOnly}>
          {point ? readoutText(point) : ""}
        </div>
      </div>
      {/* one string: separate text nodes read with a stray space before the bracket in the macOS accessibility tree (desktop r46 AX-4) */}
      <figcaption className={s.srOnly}>{`Normalised intensity (1 = ${normalisedTo(nSurface)}) against depth below the sample surface.`}</figcaption>
    </figure>
  );
}
