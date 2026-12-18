import clsx from "clsx";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Axis } from "@/api/types";
import { useApp } from "@/app/store";
import { fmtNumber } from "@/lib/format";
import { countsPath, depthTicks, depthUnit, planeAt, planeFraction } from "./depthColumnModel";
import type { Step } from "./StackFoot";
import s from "./DepthColumn.module.css";

const NAMES: Record<Axis, string> = { z: "Depth", y: "Y position", x: "X position" };
const AREA_W = 64;
/** The area's drawn height in its own units: the SVG stretches it to the column (preserveAspectRatio none). */
const AREA_H = 1000;
/** Where the marker's words reach, in px from its rule (above: negative), and half a tick label's height. */
interface Room {
  plot: number;
  from: number;
  to: number;
  half: number;
}

/** The plot's height and the marker words' extent, measured, so tick labels give way to the words
    at any zoom (a share of the column would not: at 200 % the column is short and the words are not). */
function useRoom(track: RefObject<HTMLDivElement>, words: RefObject<HTMLSpanElement>, lines: number): Room | null {
  const [room, setRoom] = useState<Room | null>(null);
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const w = words.current?.getBoundingClientRect();
      const rule = words.current?.parentElement?.getBoundingClientRect();
      const half = parseFloat(getComputedStyle(el).getPropertyValue("--leading-xs")) / 2 || 0;
      if (w && rule) setRoom({ plot: el.clientHeight, from: w.top - rule.top, to: w.bottom - rule.top, half });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [track, words, lines]);
  return room;
}

/** A tick label clear of the marker's words, by the measured room. */
const clear = (tickAt: number, markerAt: number, r: Room) => {
  const y = (tickAt - markerAt) * r.plot;
  return y + r.half <= r.from || y - r.half >= r.to;
};

/** The plane on screen: its place in the stack, its depth and what was found in it (how many structures each plane cuts through,
    depth only), in the scale bar's unit: px for an axis the file gives no size, nm or mm at the ends of the range. */
export function useDepthWords({ axis, length, umPerStep, pixels = false, slices = false }: Step) {
  const value = Math.min(useApp((st) => st.index[axis]), length - 1);
  const counts = useApp((st) => (axis === "z" ? st.overlay?.perSlice : null));
  const found = counts && counts.length === length ? counts : null;
  const { unit, per } = depthUnit((length - 1) * umPerStep, pixels, slices);
  return { value, found, unit, per, depth: `${fmtNumber(value * umPerStep * per, 1)} ${unit}`, plane: `slice ${value + 1}`, foundText: found ? `${fmtNumber(found[value] ?? 0, 0)} found` : null };
}

/** The column beside the image: depth runs down, structures found at each depth run right, and the
    marker is the plane on screen. Click or drag to move; the keys (↑ ↓ , . Shift, Home, End) are the viewer's. As a `strip`
    (a narrow stage) it is the plot alone, from the image's top to its bottom: the marker's words are on the line under the image
    (`PointerLine`), never over it. */
export function DepthColumn({ step, height, strip = false }: { step: Step; height: number; strip?: boolean }) {
  const { axis, length, umPerStep } = step;
  const track = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const { value, found, unit, per, depth: here, plane, foundText } = useDepthWords(step);
  const setIndex = useApp((st) => st.setIndex);
  const onChange = (i: number) => setIndex(axis, i);
  // or a depth preview's signal per slice (dye penetration): the profile beside the image
  const signal = useApp((st) => (axis === "z" ? st.signal : null));
  const shown = found ?? (signal && signal.length === length ? signal : null);
  const area = shown ? countsPath(shown, AREA_W, AREA_H) : null;
  const at = planeFraction(value, length);
  const span = (length - 1) * umPerStep * per || 1;
  const room = useRoom(track, words, found ? 3 : 2);
  const ticks = depthTicks((length - 1) * umPerStep * per).filter((t) => !room || clear(t / span, at, room));

  const fromPointer = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    const i = planeAt((clientY - r.top) / r.height, length);
    if (i !== value) onChange(i);
  };

  return (
    <div className={clsx(s.column, strip && s.strip)} style={{ height }}>
      <p className={s.head}>{found ? "Found per depth" : shown ? "Signal per depth" : NAMES[axis]}</p>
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
        aria-valuetext={`${here}, slice ${value + 1} of ${length}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus();
          fromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e.clientY);
        }}
      >
        <svg className={s.area} viewBox={`0 0 ${AREA_W} ${AREA_H}`} preserveAspectRatio="none" aria-hidden="true">
          {area && <path d={area} />}
        </svg>
        {ticks.map((t) => (
          <span key={t} className={s.tick} style={{ top: `${(t / span) * 100}%` }} aria-hidden="true">
            {fmtNumber(t, 0)} {unit}
          </span>
        ))}
        <Marker words={words} at={at} depth={here} plane={plane} found={foundText} strip={strip} />
      </div>
    </div>
  );
}

/** The plane on screen: a brass rule out from the axis, its depth and slice to the right; in a strip the rule alone, its words
    on the line under the image. */
function Marker({ words, at, depth, plane, found, strip }: { words: RefObject<HTMLSpanElement>; at: number; depth: string; plane: string; found: string | null; strip: boolean }) {
  return (
    <span className={s.marker} style={{ top: `${at * 100}%` }} aria-hidden="true">
      <span className={s.markerLine} />
      {!strip && (
        <span ref={words} className={s.markerText}>
          <span className={s.markerValue}>{depth}</span>
          <span className={s.markerPlane}>{plane}</span>
          {found && <span className={`${s.markerPlane} ${s.markerFound}`}>{found}</span>}
        </span>
      )}
    </span>
  );
}
