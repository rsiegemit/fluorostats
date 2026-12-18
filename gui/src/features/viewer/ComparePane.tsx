import clsx from "clsx";
import { useMemo, useRef, type MutableRefObject, type RefObject } from "react";
import { api } from "@/api/client";
import { elidedPath } from "@/components/PathValue";
import { useMeta } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Spinner } from "@/components";
import { ICON } from "@/components/icon";
import { planeOf } from "./compareModel";
import { sliceLayout } from "./layout";
import { uncalibratedAxes } from "./maths";
import { PlaneCanvas } from "./PlaneCanvas";
import { usePlanes } from "./planes";
import { paneStyle } from "./Stage";
import { StackFoot } from "./StackFoot";
import { lookOf } from "./useStagePlanes";
import { useStagePointer, useWheelZoom } from "./useStageGestures";
import type { View } from "./view";
import s from "./Viewer.module.css";
import c from "./CompareView.module.css";

interface PaneProps {
  path: string;
  name: string;
  /** The shared pan and zoom, in this pane's own pixels (every pane is the same size). */
  view: View | null;
  onView: (v: View) => void;
  space: MutableRefObject<boolean>;
  /** Set on the first pane: the box the shared view is fitted to. */
  frame?: RefObject<HTMLDivElement>;
  /** The open stack, whose analysis the inspector shows. */
  open: boolean;
  /** Draw the scale bar (one serves every pane: they share the zoom). */
  scale: boolean;
}

/** One compared stack: its name and its plane at the shared depth, zoom and contrast. */
export function ComparePane({ path, name, view, onView, space, frame, open, scale }: PaneProps) {
  const meta = useMeta(path);
  const z = useApp((st) => st.index.z);
  const nz = meta.data?.shape[1] ?? 0;
  const clamped = !!meta.data && z > nz - 1;
  return (
    <section className={c.cell} aria-label={name}>
      <header className={c.label}>
        <h2 className={clsx(c.name, open && c.open)} title={elidedPath(path, true)}>
          {name}
        </h2>
        {clamped && <span className={c.note}>Ends at slice {nz}</span>}
      </header>
      <div ref={frame} className={c.frame}>
        {meta.isError ? (
          <p className={c.error}>{meta.error.message}</p>
        ) : !meta.data || !view ? (
          <Spinner size={ICON.size} className={c.spin} />
        ) : (
          <PaneStage meta={meta.data} view={view} onView={onView} space={space} scale={scale} />
        )}
      </div>
    </section>
  );
}

interface StageProps {
  meta: StackMeta;
  view: View;
  onView: (v: View) => void;
  space: MutableRefObject<boolean>;
  scale: boolean;
}

/** The plane on black: pan by drag, zoom with the wheel, both shared with the other panes. */
function PaneStage({ meta, view, onView, space, scale }: StageProps) {
  const channels = useApp((st) => st.channels);
  const z = useApp((st) => st.index.z);
  const layout = useMemo(() => sliceLayout(meta.shape, meta.voxel_size_um, "z"), [meta]);
  const plane = planeOf(z, meta.shape[1]);
  const nc = meta.shape[0];
  const urls = Array.from({ length: nc }, (_, ch) => (channels[ch]?.visible ? api.planeUrl(meta.path, ch, "z", plane) : null));
  const { planes, loading, error } = usePlanes(urls);
  const looks = useMemo(() => Array.from({ length: nc }, (_, ch) => (channels[ch] ? lookOf(channels[ch]) : null)), [channels, nc]);
  const root = useRef<HTMLDivElement>(null);
  useWheelZoom(root, view, onView);
  const { panning, handlers } = useStagePointer({ root, view, layout, panePlanes: [planes], onView, ortho: false, space });
  const pane = layout.panes[0]!;
  const smooth = view.zoom * pane.geo.umPerCol < 1;
  return (
    <div ref={root} className={clsx(s.stage, panning && s.panning)} {...handlers}>
      <PlaneCanvas pane={0} planes={planes} looks={looks} cols={pane.geo.cols} rows={pane.geo.rows} className={clsx(s.plane, !smooth && s.pixelated)} style={paneStyle(view, pane)} />
      <StackFoot view={scale ? view : null} pixels={uncalibratedAxes(meta.voxel_size_source).has("x")} loading={loading && !error} />
      {error && <p className={c.error}>This slice could not be shown: {error.message}</p>}
    </div>
  );
}
