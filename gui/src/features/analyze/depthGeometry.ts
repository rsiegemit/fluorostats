// Geometry of the depth-profile chart: scales, line paths, the fitted curve on the
// normalised axis, and the nearest sample to a pointer.

import { scaleLinear, type ScaleLinear } from "d3-scale";
import { line } from "d3-shape";
import type { DepthOut } from "@/api/types";

export interface ChartBox {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

export interface Point {
  depth: number;
  measured: number | null;
  fit: number | null;
}

export interface DepthChartModel {
  points: Point[];
  x: ScaleLinear<number, number>;
  y: ScaleLinear<number, number>;
  measuredPath: string;
  fitPath: string | null;
  xTicks: number[];
  yTicks: number[];
}

const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * The divisor between the background-subtracted and normalised curves (the mean
 * of the top slices). λ is fitted to the absolute curve, so the fitted curve is
 * divided by this to sit on the normalised axis. Median of the per-slice ratios.
 */
export function surfaceReference(profile: DepthOut["profile"]): number | null {
  const ratios: number[] = [];
  profile.bg_subtracted.forEach((b, i) => {
    const n = profile.normalized[i];
    if (finite(b) && finite(n) && n !== 0) ratios.push(b / n);
  });
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  const mid = Math.floor(ratios.length / 2);
  return ratios.length % 2 ? ratios[mid]! : (ratios[mid - 1]! + ratios[mid]!) / 2;
}

/** Measured normalised intensity and, when the fit holds, the fitted exponential at each depth. */
export function depthPoints(out: Pick<DepthOut, "profile" | "fit">): Point[] {
  const { profile, fit } = out;
  const ref = surfaceReference(profile);
  const useFit = fit.fit_ok && finite(fit.lambda_um) && fit.lambda_um > 0 && finite(fit.I0) && ref !== null;
  return profile.depth_um.map((depth, i) => {
    const m = profile.normalized[i];
    return {
      depth,
      measured: finite(m) ? m : null,
      fit: useFit ? (fit.I0! * Math.exp(-depth / fit.lambda_um!)) / ref! : null,
    };
  });
}

/** Scales and paths for a chart of the given size. */
export function depthChartModel(points: Point[], box: ChartBox): DepthChartModel {
  const { width, height, margin } = box;
  const maxDepth = Math.max(1, ...points.map((p) => p.depth));
  const values = points.flatMap((p) => [p.measured, p.fit]).filter(finite);
  const top = Math.max(1.1, ...values.map((v) => v * 1.08));
  const bottom = Math.min(0, ...values);
  const x = scaleLinear().domain([0, maxDepth]).range([margin.left, width - margin.right]);
  const y = scaleLinear().domain([bottom, top]).nice(4).range([height - margin.bottom, margin.top]);
  const path = (get: (p: Point) => number | null) =>
    line<Point>()
      .defined((p) => finite(get(p)))
      .x((p) => x(p.depth))
      .y((p) => y(get(p) as number))(points) ?? "";
  const hasFit = points.some((p) => p.fit !== null);
  return {
    points,
    x,
    y,
    measuredPath: path((p) => p.measured),
    fitPath: hasFit ? path((p) => p.fit) : null,
    xTicks: x.ticks(5),
    yTicks: y.ticks(4),
  };
}

/** Index of the sample closest in depth to a pixel x; -1 when there are none. */
export function nearestIndex(points: Point[], x: ScaleLinear<number, number>, px: number): number {
  if (!points.length) return -1;
  const depth = x.invert(px);
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i]!.depth - depth) < Math.abs(points[best]!.depth - depth)) best = i;
  }
  return best;
}
