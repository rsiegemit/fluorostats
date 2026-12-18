import clsx from "clsx";
import { useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { api } from "@/api/client";
import type { Axis, StackMeta } from "@/api/types";
import { useApp, type Overlay } from "@/app/store";
import { crosshair, type Layout, type Pane } from "./layout";
import { overlayIndex, type ChannelLook } from "./maths";
import { overlayOpacity, showsObjects } from "./overlayDisplay";
import { PlaneCanvas } from "./PlaneCanvas";
import type { Plane, PlanesState } from "./planes";
import { useStagePlanes } from "./useStagePlanes";
import { useStagePointer, useWheelZoom } from "./useStageGestures";
import type { View } from "./view";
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

/** Screen-space box of a world rectangle. */
const box = (v: View, x: number, y: number, w: number, h: number): CSSProperties => ({
  left: v.tx + x * v.zoom,
  top: v.ty + y * v.zoom,
  width: w * v.zoom,
  height: h * v.zoom,
});

/** CSS for an element whose natural columns run along the pane (transposed panes run them down). */
export function paneStyle(v: View, p: Pane): CSSProperties {
  if (!p.transpose) return box(v, p.x, p.y, p.w, p.h);
  return { ...box(v, p.x, p.y, p.h, p.w), transform: "matrix(0, 1, 1, 0, 0, 0)", transformOrigin: "0 0" };
}

interface PaneLayerProps {
  pane: Pane;
  paneIndex: number;
  view: View;
  planes: (Plane | null)[];
  looks: (ChannelLook | null)[];
  overlay: Overlay | null;
  overlayUrl: string | null;
  onOverlayError: (url: string) => void;
}

/** One pane: its composited canvas, with the analysis overlay image above it when there is one. */
function PaneLayer({ pane, paneIndex, view, planes, looks, overlay, overlayUrl, onOverlayError }: PaneLayerProps) {
  const smooth = view.zoom * pane.geo.umPerCol < 1;
  return (
    <div>
      <PlaneCanvas
        pane={paneIndex}
        planes={planes}
        looks={looks}
        cols={pane.geo.cols}
        rows={pane.geo.rows}
        className={clsx(s.plane, !smooth && s.pixelated)}
        style={paneStyle(view, pane)}
      />
      {overlayUrl && (
        <img
          src={overlayUrl}
          alt=""
          draggable={false}
          data-overlay-pane={paneIndex}
          className={clsx(s.plane, s.pixelated, s.overlay)}
          style={{ ...paneStyle(view, pane), opacity: overlayOpacity(overlay) }}
          onError={() => onOverlayError(overlayUrl)}
        />
      )}
    </div>
  );
}

/** The crosshair lines marking the current slice position in every orthogonal pane. */
function Crosshair({ layout, view, index }: { layout: Layout; view: View; index: Record<Axis, number> }) {
  return (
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
  );
}

/** The panes on black: pan by drag, zoom with the wheel, click (orthogonal) to move the crosshair. */
export function Stage({ meta, layout, view, onView, onFit, mip, ortho, space, onStatus }: Props) {
  const index = useApp((st) => st.index);
  const overlay = useApp((st) => st.overlay);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const root = useRef<HTMLDivElement>(null);

  const { panePlanes, looks } = useStagePlanes({ meta, layout, mip, ortho, onStatus });
  useWheelZoom(root, view, onView);
  const { panning, handlers } = useStagePointer({ root, view, layout, panePlanes, onView, ortho, space });

  const overlayFor = (p: Pane) => {
    if (!overlay?.visible || mip) return null;
    const extent = meta.shape[1 + "zyx".indexOf(p.axis)]!;
    const url = (showsObjects(overlay) ? api.objectsOverlayUrl : api.overlayUrl)(overlay.previewId, p.axis, overlayIndex(p.axis, index[p.axis], overlay.scale, extent, overlay.shape["zyx".indexOf(p.axis)]!));
    return failed.has(url) ? null : url;
  };

  return (
    <div ref={root} className={clsx(s.stage, panning && s.panning)} {...handlers} onDoubleClick={onFit}>
      {layout.panes.map((p, i) => (
        <PaneLayer
          key={`${p.axis}`}
          pane={p}
          paneIndex={i}
          view={view}
          planes={panePlanes[i]!}
          looks={looks}
          overlay={overlay}
          overlayUrl={overlayFor(p)}
          onOverlayError={(url) => setFailed((f) => new Set(f).add(url))}
        />
      ))}
      {ortho && <Crosshair layout={layout} view={view} index={index} />}
    </div>
  );
}
