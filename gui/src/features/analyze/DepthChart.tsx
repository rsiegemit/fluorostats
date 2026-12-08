import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { fmtNumber } from "@/lib/format";
import { depthChartModel, nearestIndex, type ChartBox, type Point } from "./depthGeometry";
import s from "./Results.module.css";

const BOX: ChartBox = { width: 316, height: 196, margin: { top: 10, right: 10, bottom: 34, left: 38 } };

/** Normalised intensity against depth below the surface, with the fitted exponential. */
export function DepthChart({ points }: { points: Point[] }) {
  const m = useMemo(() => depthChartModel(points, BOX), [points]);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const hasFit = m.fitPath !== null;
  const { margin, width, height } = BOX;

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * width;
    setHover(nearestIndex(points, m.x, px));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const d = e.key === "ArrowRight" ? 1 : -1;
    setHover((h) => Math.min(Math.max((h ?? (d > 0 ? -1 : points.length)) + d, 0), points.length - 1));
  };

  const p = hover !== null ? points[hover] : undefined;
  const tipLeft = p ? m.x(p.depth) > width / 2 : false;

  return (
    <figure className={s.chart}>
      <div className={s.legendRow} aria-hidden="true">
        <span className={s.key}>
          <svg width="16" height="6">
            <line x1="1" x2="15" y1="3" y2="3" className={s.measuredLine} />
          </svg>
          Measured
        </span>
        {hasFit && (
          <span className={s.key}>
            <svg width="16" height="6">
              <line x1="1" x2="15" y1="3" y2="3" className={s.fitLine} />
            </svg>
            Exponential fit
          </span>
        )}
        <span className={s.yUnit}>Intensity, surface = 1</span>
      </div>
      <div className={s.plot}>
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${height}`}
          className={s.svg}
          role="img"
          tabIndex={0}
          aria-label={`Intensity against depth, ${points.length} slices to ${fmtNumber(points[points.length - 1]?.depth)} µm. Use the arrow keys to read values.`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
        >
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
          {m.fitPath && <path d={m.fitPath} className={s.fitLine} />}
          <path d={m.measuredPath} className={s.measuredLine} />
          {p && (
            <g>
              <line x1={m.x(p.depth)} x2={m.x(p.depth)} y1={margin.top} y2={height - margin.bottom} className={s.crosshair} />
              {p.measured !== null && <circle cx={m.x(p.depth)} cy={m.y(p.measured)} r={4} className={s.dotMeasured} />}
              {p.fit !== null && <circle cx={m.x(p.depth)} cy={m.y(p.fit)} r={4} className={s.dotFit} />}
            </g>
          )}
        </svg>
        {p && (
          <div className={s.tip} style={{ left: `${(m.x(p.depth) / width) * 100}%`, transform: tipLeft ? "translateX(calc(-100% - 10px))" : "translateX(10px)" }} role="status">
            <div className={s.tipHead}>{fmtNumber(p.depth)} µm deep</div>
            <div className={s.tipRow}>
              <svg width="12" height="6" aria-hidden="true">
                <line x1="1" x2="11" y1="3" y2="3" className={s.measuredLine} />
              </svg>
              <strong>{fmtNumber(p.measured, 3)}</strong> measured
            </div>
            {p.fit !== null && (
              <div className={s.tipRow}>
                <svg width="12" height="6" aria-hidden="true">
                  <line x1="1" x2="11" y1="3" y2="3" className={s.fitLine} />
                </svg>
                <strong>{fmtNumber(p.fit, 3)}</strong> fit
              </div>
            )}
          </div>
        )}
      </div>
      <figcaption className={s.srOnly}>Normalised intensity (1 = mean of the top slices) against depth below the gel surface.</figcaption>
    </figure>
  );
}
