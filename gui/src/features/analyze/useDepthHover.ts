import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { ScaleLinear } from "d3-scale";
import { nearestIndex, type Point } from "./depthGeometry";

/**
 * The sample the depth chart reads out: the one nearest the pointer, or stepped
 * with the arrow keys. `width` is the chart's viewBox width, which the pointer's
 * pixel position is scaled to.
 */
export function useDepthHover(points: Point[], x: ScaleLinear<number, number>, width: number) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * width;
    setHover(nearestIndex(points, x, px));
  };
  const onKey = (e: KeyboardEvent) => {
    // a slider's keys: ← / → step a slice, Home and End go to the first and the last
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setHover(e.key === "Home" ? 0 : points.length - 1);
      return;
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const d = e.key === "ArrowRight" ? 1 : -1;
    setHover((h) => Math.min(Math.max((h ?? (d > 0 ? -1 : points.length)) + d, 0), points.length - 1));
  };

  const point = hover !== null ? points[hover] : undefined;
  const handlers = { onPointerMove: onMove, onPointerLeave: () => setHover(null), onKeyDown: onKey, onBlur: () => setHover(null) };
  return { svg, index: hover, point, handlers };
}
