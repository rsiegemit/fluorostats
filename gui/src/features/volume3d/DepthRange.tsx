import clsx from "clsx";
import { useRef } from "react";
import s from "./Volume3D.module.css";

interface Props {
  /** Inclusive slice range. */
  value: [number, number];
  onChange: (v: [number, number]) => void;
  slices: number;
  /** µm per slice, for the read-out. */
  stepUm: number;
}

const um = (v: number) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ""));

/** A two-handle depth range: drag either handle, or focus one and use the arrow keys
    (Shift moves ten slices, Home and End jump to the ends). */
export function DepthRange({ value, onChange, slices, stepUm }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [a, b] = value;
  const last = Math.max(1, slices - 1);
  const pct = (i: number) => (i / last) * 100;

  const at = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * last);
  };
  const set = (handle: 0 | 1, i: number) => {
    const next: [number, number] = handle === 0 ? [Math.min(i, b), b] : [a, Math.max(i, a)];
    if (next[0] !== a || next[1] !== b) onChange(next);
  };

  const drag = (handle: 0 | 1) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => set(handle, at(ev.clientX));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const keys = (handle: 0 | 1) => (e: React.KeyboardEvent) => {
    const cur = handle === 0 ? a : b;
    const big = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - big;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + big;
    if (e.key === "PageDown") next = cur - 10;
    if (e.key === "PageUp") next = cur + 10;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    set(handle, Math.min(Math.max(next, 0), last));
  };

  const onTrack = (e: React.PointerEvent<HTMLDivElement>) => {
    const i = at(e.clientX);
    set(Math.abs(i - a) <= Math.abs(i - b) ? 0 : 1, i);
  };

  const handle = (h: 0 | 1, label: string) => {
    const v = h === 0 ? a : b;
    return (
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={v}
        aria-valuetext={`${um(v * stepUm)} µm deep`}
        className={s.rangeThumb}
        style={{ left: `${pct(v)}%` }}
        onPointerDown={drag(h)}
        onKeyDown={keys(h)}
      />
    );
  };

  const full = a === 0 && b === last;
  return (
    <div className={s.depth}>
      <div className={s.rangeTrack} ref={track} onPointerDown={onTrack}>
        <div className={s.rangeRail} />
        <div className={clsx(s.rangeFill, full && s.rangeFull)} style={{ left: `${pct(a)}%`, right: `${100 - pct(b)}%` }} />
        {handle(0, "Shallowest depth shown")}
        {handle(1, "Deepest depth shown")}
      </div>
      <span className={s.depthValue}>
        {um(a * stepUm)}–{um((b + 1) * stepUm)} µm
      </span>
    </div>
  );
}
