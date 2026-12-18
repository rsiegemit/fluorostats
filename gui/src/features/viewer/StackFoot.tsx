import type { CSSProperties } from "react";
import clsx from "clsx";
import { Notice, Spinner } from "@/components";
import { ICON } from "@/components/icon";
import type { Axis } from "@/api/types";
import { useApp } from "@/app/store";
import { firstPaneCorner, paneLabels, type Layout } from "./layout";
import { niceScaleBar } from "./maths";
import type { PlanesState } from "./planes";
import type { View } from "./view";
import s from "./Viewer.module.css";
import { stopped } from "@/lib/format";

/** The axis the depth column steps along, how many planes it has, and their spacing. */
export interface Step {
  axis: Axis;
  length: number;
  umPerStep: number;
  /** The file records no size along this axis: its ruler says pixels, as the scale bar does. */
  pixels?: boolean;
  /** Only the z-step is missing (the in-plane size was read): the depth ruler counts slices, never pixels. */
  slices?: boolean;
}

/** The scale bar's longest length on screen (px), and its longest share of the image's width shown. */
const BAR_PX = 120;
const BAR_SHARE = 0.3;
/** The narrowest image on screen (px) that also shows the zoom: on a smaller one (a window at 200 %) the scale bar alone, never a badge over a third of it (r13 aes X19). */
const ZOOM_FROM_PX = 200;

/** On the image, bottom right: the zoom (screen pixels per image pixel, as a percentage), the scale bar, and a spinner while planes load. `corner`: the
    first pane's bottom-right on screen (side views), which the foot keeps to so it stands on the XY image, not over the XZ strip. */
export function StackFoot({ view, loading, zoom = null, pixels = false, corner = null, paneWidth = null }: { view: View | null; loading: boolean; zoom?: number | null; pixels?: boolean; corner?: { right: number; bottom: number } | null; paneWidth?: number | null }) {
  // a file that records no pixel size is laid out at 1 µm per pixel: its bar is in pixels, never in placeholder µm;
  // on a small image (side views at high zoom) it keeps to a share of the image's width, as the saved PNG's does
  const longest = paneWidth === null ? BAR_PX : Math.min(BAR_PX, paneWidth * BAR_SHARE);
  const bar = view ? niceScaleBar(1 / view.zoom, longest, pixels) : null;
  const place = corner ? ({ "--pane-right": corner.right, "--pane-bottom": corner.bottom } as CSSProperties) : undefined;
  return (
    <div className={clsx(s.foot, corner && s.footOnPane)} style={place}>
      {loading && <Spinner size={ICON.size} className={s.footSpin} />}
      {zoom !== null && (paneWidth === null || paneWidth >= ZOOM_FROM_PX) && (
        <span className={s.zoom} role="img" aria-label={`Zoom ${zoom} %`}>
          {zoom} %
        </span>
      )}
      {bar && (
        <div className={s.scalebar} role="img" aria-label={`Scale bar ${bar.label}`}>
          <span className={s.scalebarLabel}>{bar.label}</span>
          <span className={s.scalebarBar} style={{ width: bar.px }} />
        </div>
      )}
    </div>
  );
}

/** What the viewer writes over the image: in side views each strip's plane name ("XZ", "YZ") in its top-left
    corner, haloed like the scale bar; the zoom and scale bar on the XY image's bottom right. */
export function ImageMarks({ layout, view, ortho, pixels, loading }: { layout: Layout; view: View | null; ortho: boolean; pixels: boolean; loading: boolean }) {
  const xy = layout.panes[0]!;
  return (
    <>
      {ortho &&
        view &&
        paneLabels(layout, view).map((l) => (
          <span key={l.name} className={s.paneLabel} style={{ left: l.left, top: l.top }} aria-hidden="true">
            {l.name}
          </span>
        ))}
      <StackFoot view={view} pixels={pixels} loading={loading} zoom={view && Math.round(view.zoom * xy.geo.umPerCol * 100)} corner={ortho && view ? firstPaneCorner(layout, view) : null} paneWidth={view && xy.w * view.zoom} />
    </>
  );
}

interface AlertProps {
  channelCount: number;
  stageError: PlanesState["error"];
  saveError: string | null;
}

/** What needs the reader's attention over the stage: a plane that failed, a PNG that did not save, or no visible channel. */
export function StackAlert({ channelCount, stageError, saveError }: AlertProps) {
  const channels = useApp((st) => st.channels);
  const noneVisible = channels.length === channelCount && !channels.some((c) => c.visible);
  if (!stageError && !saveError && !noneVisible) return null;
  return (
    <div className={s.alert}>
      {stageError ? (
        <Notice tone="error" title="This slice could not be shown">
          {stopped(stageError.message)} Try another plane, or open the stack again.
        </Notice>
      ) : saveError ? (
        <Notice tone="error" title="The PNG was not saved">
          {saveError}
        </Notice>
      ) : (
        <Notice tone="info" live>All channels are hidden. Turn one on in Display, above the image.</Notice>
      )}
    </div>
  );
}
