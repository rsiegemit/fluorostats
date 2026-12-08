import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { api } from "@/api/client";
import type { Axis, StackMeta } from "@/api/types";
import { CHANNEL_COLORS, useApp, type ChannelDisplay } from "@/app/store";
import { crosshair, hitTest, toStack, type Layout, type Pane } from "./layout";
import { axisLength, hexToRgb, overlayIndex, type ChannelLook } from "./maths";
import { overlayOpacity } from "./overlayLabel";
import { PlaneCanvas } from "./PlaneCanvas";
import { prefetch, usePlanes, type Plane, type PlanesState } from "./planes";
import { toWorld, wheelFactor, zoomAt, type View } from "./view";
import s from "./Viewer.module.css";

interface Props {
  meta: StackMeta;
  layout: Layout;
  view: View;
  onView: (v: View) => void;
  onFit: () => void;
  mip: boolean;
  ortho: boolean;
  space: MutableRefObject<boolean>;
  onStatus: (st: Pick<PlanesState, "loading" | "error">) => void;
}

const ids = new WeakMap<Plane, number>();
let nextId = 1;
/** A stable number per decoded plane object (0 for none). */
function planeId(p: Plane | null): number {
  if (!p) return 0;
  let id = ids.get(p);
  if (!id) {
    id = nextId++;
    ids.set(p, id);
  }
  return id;
}

const lookOf =(c: ChannelDisplay): ChannelLook | null =>
  c.visible ? { min: c.min, max: c.max, gamma: c.gamma, rgb: hexToRgb(CHANNEL_COLORS[c.color]) } : null;

/** Screen-space box of a world rectangle. */
const box = (v: View, x: number, y: number, w: number, h: number): CSSProperties => ({
  left: v.tx + x * v.zoom,
  top: v.ty + y * v.zoom,
  width: w * v.zoom,
  height: h * v.zoom,
});

/** CSS for an element whose natural columns run along the pane (transposed panes run them down). */
function paneStyle(v: View, p: Pane): CSSProperties {
  if (!p.transpose) return box(v, p.x, p.y, p.w, p.h);
  return { ...box(v, p.x, p.y, p.h, p.w), transform: "matrix(0, 1, 1, 0, 0, 0)", transformOrigin: "0 0" };
}

function planeUrls(meta: StackMeta, layout: Layout, channels: ChannelDisplay[], index: Record<Axis, number>, mip: boolean) {
  return layout.panes.flatMap((p) =>
    channels.map((c, ch) => {
      if (!c.visible) return null;
      return mip ? api.mipUrl(meta.path, ch, p.axis) : api.planeUrl(meta.path, ch, p.axis, index[p.axis]);
    }),
  );
}

/** The panes on black: pan by drag, zoom with the wheel, click (orthogonal) to move the crosshair. */
export function Stage({ meta, layout, view, onView, onFit, mip, ortho, space, onStatus }: Props) {
  const channels = useApp((st) => st.channels);
  const index = useApp((st) => st.index);
  const setIndex = useApp((st) => st.setIndex);
  const setCursor = useApp((st) => st.setCursor);
  const overlay = useApp((st) => st.overlay);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [panning, setPanning] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const urls = planeUrls(meta, layout, channels, index, mip);
  const { planes, loading, error } = usePlanes(urls);
  const nCh = channels.length;
  const looks = useMemo(() => channels.map(lookOf), [channels]);
  // Stable per-pane slices so a pane redraws only when its own planes change.
  const planeKey = planes.map(planeId).join("|");
  const panePlanes = useMemo(
    () => layout.panes.map((_, i) => planes.slice(i * nCh, (i + 1) * nCh)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planeKey, layout, nCh],
  );

  useEffect(() => onStatus({ loading, error }), [loading, error, onStatus]);

  // Warm the cache with the neighbouring planes along the stepping axis.
  const stepAxis: Axis = ortho ? "z" : layout.panes[0]!.axis;
  const stepIndex = index[stepAxis];
  useEffect(() => {
    if (loading || mip) return;
    const n = axisLength(meta.shape, stepAxis);
    const near = [1, -1, 2, -2, 3, -3, 4, -4].map((d) => stepIndex + d).filter((i) => i >= 0 && i < n);
    prefetch(
      near.flatMap((i) => channels.flatMap((c, ch) => (c.visible ? [api.planeUrl(meta.path, ch, stepAxis, i)] : []))),
    );
  }, [loading, mip, meta, stepAxis, stepIndex, channels]);

  // Wheel zoom around the pointer (non-passive so the page never scrolls).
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
  }, []);

  const drag = useRef<{ x: number; y: number; view: View; moved: boolean; pan: boolean } | null>(null);
  const frame = useRef(0);

  const readout = (sx: number, sy: number) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const [wx, wy] = toWorld(view, sx, sy);
      const hit = hitTest(layout, wx, wy);
      if (!hit) return setCursor(null);
      const p = layout.panes[hit.pane]!;
      const xyz = toStack(p.axis, hit.col, hit.row, index);
      const first = channels.findIndex((c) => c.visible);
      const plane = first >= 0 ? panePlanes[hit.pane]?.[first] : null;
      const value = plane && plane.width === p.geo.cols ? (plane.data[hit.row * plane.width + hit.col] ?? null) : null;
      setCursor({ x: xyz.x, y: xyz.y, z: xyz.z, value });
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pan = e.button === 1 || !!space.current;
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false, pan };
    if (pan) setPanning(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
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

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (!d || d.moved || d.pan || !ortho) return;
    const [sx, sy] = local(e);
    const [wx, wy] = toWorld(view, sx, sy);
    const hit = hitTest(layout, wx, wy);
    if (!hit) return;
    const p = layout.panes[hit.pane]!;
    const xyz = toStack(p.axis, hit.col, hit.row, index);
    for (const a of ["z", "y", "x"] as const) if (a !== p.axis && xyz[a] !== index[a]) setIndex(a, xyz[a]);
  };

  const overlayFor = (p: Pane) => {
    if (!overlay?.visible || mip) return null;
    const url = api.overlayUrl(overlay.previewId, p.axis, overlayIndex(p.axis, index[p.axis], overlay.scale));
    return failed.has(url) ? null : url;
  };

  return (
    <div
      ref={root}
      className={clsx(s.stage, panning && s.panning)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = null;
        setPanning(false);
      }}
      onPointerLeave={() => {
        cancelAnimationFrame(frame.current);
        setCursor(null);
      }}
      onDoubleClick={onFit}
    >
      {layout.panes.map((p, i) => {
        const smooth = view.zoom * p.geo.umPerCol < 1;
        const ov = overlayFor(p);
        return (
          <div key={`${p.axis}`}>
            <PlaneCanvas
              pane={i}
              planes={panePlanes[i]!}
              looks={looks}
              cols={p.geo.cols}
              rows={p.geo.rows}
              className={clsx(s.plane, !smooth && s.pixelated)}
              style={paneStyle(view, p)}
            />
            {ov && (
              <img
                src={ov}
                alt=""
                draggable={false}
                data-overlay-pane={i}
                className={clsx(s.plane, s.pixelated, s.overlay)}
                style={{ ...paneStyle(view, p), opacity: overlayOpacity(overlay) }}
                onError={() => setFailed((f) => new Set(f).add(ov))}
              />
            )}
          </div>
        );
      })}
      {ortho && (
        <svg className={s.crosshair} aria-hidden="true">
          {layout.panes.flatMap((p) =>
            crosshair(p, index).map(([x1, y1, x2, y2], k) => (
              <line
                key={`${p.axis}${k}`}
                x1={view.tx + x1 * view.zoom}
                y1={view.ty + y1 * view.zoom}
                x2={view.tx + x2 * view.zoom}
                y2={view.ty + y2 * view.zoom}
              />
            )),
          )}
        </svg>
      )}
    </div>
  );
}
