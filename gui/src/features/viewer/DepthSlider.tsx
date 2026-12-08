import { useRef } from "react";
import type { Axis } from "@/api/types";
import { fmtNumber } from "@/lib/format";
import s from "./Viewer.module.css";

interface Props {
  axis: Axis;
  length: number;
  value: number;
  umPerStep: number;
  onChange: (i: number) => void;
}

const NAMES: Record<Axis, string> = { z: "Depth", y: "Y position", x: "X position" };

/** The vertical position slider on the right edge: top is the first plane. Keys
    (↑ ↓ , . Shift, Home, End) are handled by the viewer so they work anywhere in it. */
export function DepthSlider({ axis, length, value, umPerStep, onChange }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const last = Math.max(1, length - 1);
  const pct = (value / last) * 100;
  const um = fmtNumber(value * umPerStep, 1);

  const fromPointer = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    const i = Math.round(t * last);
    if (i !== value) onChange(i);
  };

  return (
    <div className={s.depth}>
      <span className={s.depthName}>{NAMES[axis]}</span>
      <div
        ref={track}
        className={s.depthTrack}
        role="slider"
        tabIndex={0}
        aria-label={NAMES[axis]}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={length - 1}
        aria-valuenow={value}
        aria-valuetext={`${um} µm, plane ${value + 1} of ${length}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          fromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e.clientY);
        }}
      >
        <span className={s.depthRail} />
        <span className={s.depthFill} style={{ height: `${pct}%` }} />
        <span className={s.depthThumb} style={{ top: `${pct}%` }}>
          <span className={s.depthValue}>{um} µm</span>
        </span>
      </div>
      <span className={s.depthCount}>
        {value + 1}
        <span className={s.depthOf}>/{length}</span>
      </span>
    </div>
  );
}
