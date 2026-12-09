import { useRef } from "react";
import type { Axis } from "@/api/types";
import { useApp } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { countsPath, depthTicks, planeAt, planeFraction } from "./depthColumnModel";
import type { Step } from "./StackFoot";
import s from "./DepthColumn.module.css";

const NAMES: Record<Axis, string> = { z: "Depth", y: "Y position", x: "X position" };
const AREA_W = 64;
/** Tick labels this close above or below the marker (as a share of the column) give way to its words. */
const CLEAR_ABOVE = 0.04;
const CLEAR_BELOW = 0.1;

/** The column beside the image: depth runs down, structures found at each depth run right, and the
    marker is the plane on screen. Click or drag to move; the keys (↑ ↓ , . Shift, Home, End) are the viewer's. */
export function DepthColumn({ step: { axis, length, umPerStep }, height }: { step: Step; height: number }) {
  const track = useRef<HTMLDivElement>(null);
  const value = Math.min(useApp((st) => st.index[axis]), length - 1);
  const setIndex = useApp((st) => st.setIndex);
  const onChange = (i: number) => setIndex(axis, i);
  // how many structures each plane cuts through (depth only), drawn as an area
  const counts = useApp((st) => (axis === "z" ? st.overlay?.perSlice : null));
  const shown = counts && counts.length === length ? counts : null;
  const area = shown ? countsPath(shown, AREA_W, 1000) : null;
  const at = planeFraction(value, length);
  const um = fmtNumber(value * umPerStep, 1);
  const span = (length - 1) * umPerStep || 1;
  const ticks = depthTicks((length - 1) * umPerStep).filter((t) => t / span < at - CLEAR_ABOVE || t / span > at + CLEAR_BELOW);

  const fromPointer = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    const i = planeAt((clientY - r.top) / r.height, length);
    if (i !== value) onChange(i);
  };

  return (
    <div className={s.column} style={{ height }}>
      <p className={s.head}>{shown ? "Found per depth" : NAMES[axis]}</p>
      <div
        ref={track}
        className={s.plot}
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
        <svg className={s.area} viewBox={`0 0 ${AREA_W} 1000`} preserveAspectRatio="none" aria-hidden="true">
          {area && <path d={area} />}
        </svg>
        {ticks.map((t) => (
          <span key={t} className={s.tick} style={{ top: `${(t / span) * 100}%` }} aria-hidden="true">
            {fmtNumber(t, 0)} µm
          </span>
        ))}
        <Marker at={at} um={um} plane={`slice ${value + 1}`} found={shown ? `${shown[value]} found` : null} />
      </div>
    </div>
  );
}

/** The plane on screen: a brass rule out from the axis, its depth and slice to the right. */
function Marker({ at, um, plane, found }: { at: number; um: string; plane: string; found: string | null }) {
  return (
    <span className={s.marker} style={{ top: `${at * 100}%` }} aria-hidden="true">
      <span className={s.markerLine} />
      <span className={s.markerText}>
        <span className={s.markerValue}>{um} µm</span>
        <span className={s.markerPlane}>{plane}</span>
        {found && <span className={s.markerPlane}>{found}</span>}
      </span>
    </span>
  );
}
