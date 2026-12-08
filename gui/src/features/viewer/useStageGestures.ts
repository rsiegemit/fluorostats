import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent, type RefObject } from "react";
import type { Axis } from "@/api/types";
import { useApp } from "@/app/store";
import { hitTest, toStack, type Layout } from "./layout";
import type { Plane } from "./planes";
import { toWorld, wheelFactor, zoomAt, type View } from "./view";

/** Wheel zoom around the pointer (non-passive so the page never scrolls). */
export function useWheelZoom(root: RefObject<HTMLDivElement | null>, view: View, onView: (v: View) => void) {
  const latest = useRef({ view, onView });
  latest.current = { view, onView };
  useEffect(() => {
    const el = root.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const { view: v, onView: set } = latest.current;
      set(zoomAt(v, wheelFactor(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY), e.clientX - r.left, e.clientY - r.top));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [root]);
}

/** The pane pixel under a screen point and its stack coordinates, or null off the panes. */
function pickAt(layout: Layout, view: View, index: Record<Axis, number>, sx: number, sy: number) {
  const [wx, wy] = toWorld(view, sx, sy);
  const hit = hitTest(layout, wx, wy);
  if (!hit) return null;
  const pane = layout.panes[hit.pane]!;
  return { hit, pane, xyz: toStack(pane.axis, hit.col, hit.row, index) };
}

/** The stack position and value under the pointer, published to the status bar once per frame. */
function useCursorReadout(layout: Layout, view: View, panePlanes: (Plane | null)[][]) {
  const channels = useApp((st) => st.channels);
  const index = useApp((st) => st.index);
  const setCursor = useApp((st) => st.setCursor);
  const frame = useRef(0);

  const readout = (sx: number, sy: number) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const pick = pickAt(layout, view, index, sx, sy);
      if (!pick) return setCursor(null);
      const { hit, pane, xyz } = pick;
      const first = channels.findIndex((c) => c.visible);
      const plane = first >= 0 ? panePlanes[hit.pane]?.[first] : null;
      const value = plane && plane.width === pane.geo.cols ? (plane.data[hit.row * plane.width + hit.col] ?? null) : null;
      setCursor({ x: xyz.x, y: xyz.y, z: xyz.z, value });
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const clear = () => {
    cancelAnimationFrame(frame.current);
    setCursor(null);
  };

  return { readout, clear };
}

interface Options {
  root: RefObject<HTMLDivElement | null>;
  view: View;
  layout: Layout;
  panePlanes: (Plane | null)[][];
  onView: (v: View) => void;
  ortho: boolean;
  space: MutableRefObject<boolean>;
}

/** Pan by drag (or with Space / the middle button), click to move the crosshair, and the live cursor readout. */
export function useStagePointer({ root, view, layout, panePlanes, onView, ortho, space }: Options) {
  const index = useApp((st) => st.index);
  const setIndex = useApp((st) => st.setIndex);
  const [panning, setPanning] = useState(false);
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean; pan: boolean } | null>(null);
  const { readout, clear } = useCursorReadout(layout, view, panePlanes);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pan = e.button === 1 || !!space.current;
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false, pan };
    if (pan) setPanning(true);
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 3) {
        d.moved = true;
        setPanning(true);
      }
      if (d.moved) return onView({ ...d.view, tx: d.view.tx + dx, ty: d.view.ty + dy });
    }
    const [sx, sy] = local(e);
    readout(sx, sy);
  };

  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (!d || d.moved || d.pan || !ortho) return;
    const [sx, sy] = local(e);
    const pick = pickAt(layout, view, index, sx, sy);
    if (!pick) return;
    const { pane, xyz } = pick;
    for (const a of ["z", "y", "x"] as const) if (a !== pane.axis && xyz[a] !== index[a]) setIndex(a, xyz[a]);
  };

  const onPointerCancel = () => {
    drag.current = null;
    setPanning(false);
  };

  return { panning, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave: clear } };
}
