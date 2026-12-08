import { useMemo, useRef } from "react";
import { displayValue, logHeights } from "./maths";
import s from "./DisplayPanel.module.css";

interface Props {
  counts: number[];
  min: number;
  max: number;
  gamma: number;
  color: string;
  label: string;
  onChange: (min: number, max: number) => void;
}

const W = 256;
const H = 64;

/** Log-scaled histogram of the display bytes with draggable min / max handles
    and the resulting brightness curve. */
export function Histogram({ counts, min, max, gamma, color, label, onChange }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef<"min" | "max" | null>(null);

  const area = useMemo(() => {
    const hs = logHeights(counts);
    const pts = hs.map((h, i) => `${(i + 0.5) * (W / hs.length)},${H - h * (H - 2)}`);
    return `M0,${H} L${pts.join(" L")} L${W},${H} Z`;
  }, [counts]);

  const curve = useMemo(() => {
    const pts: string[] = [];
    for (let v = 0; v <= 255; v += 3) pts.push(`${v},${H - displayValue(v, min, max, gamma) * (H - 2) - 1}`);
    pts.push(`${W},${H - displayValue(255, min, max, gamma) * (H - 2) - 1}`);
    return `M${pts.join(" L")}`;
  }, [min, max, gamma]);

  const valueAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * 255);
  };
  const set = (which: "min" | "max", v: number) => {
    if (which === "min") onChange(Math.min(v, max - 1), max);
    else onChange(min, Math.max(v, min + 1));
  };

  const handle = (which: "min" | "max") => {
    const v = which === "min" ? min : max;
    return (
      <div
        className={s.handle}
        style={{ left: `${(v / 255) * 100}%` }}
        role="slider"
        tabIndex={0}
        aria-label={`${label} ${which === "min" ? "minimum" : "maximum"}`}
        aria-valuemin={which === "min" ? 0 : min + 1}
        aria-valuemax={which === "min" ? max - 1 : 255}
        aria-valuenow={v}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? step : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : 0;
          if (!d) return;
          e.preventDefault();
          set(which, Math.min(255, Math.max(0, v + d)));
        }}
      >
        <span className={s.grip} />
      </div>
    );
  };

  return (
    <div
      ref={ref}
      className={s.histogram}
      onPointerDown={(e) => {
        const v = valueAt(e.clientX);
        grab.current = Math.abs(v - min) < Math.abs(v - max) || v < min ? "min" : "max";
        e.currentTarget.setPointerCapture(e.pointerId);
        set(grab.current, v);
      }}
      onPointerMove={(e) => grab.current && set(grab.current, valueAt(e.clientX))}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={s.histSvg} aria-hidden="true">
        <rect x={0} y={0} width={min} height={H} className={s.clipped} />
        <rect x={max} y={0} width={W - max} height={H} className={s.clipped} />
        <path d={area} fill={color} fillOpacity={0.38} />
        <path d={curve} fill="none" stroke={color} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
      </svg>
      {handle("min")}
      {handle("max")}
    </div>
  );
}
