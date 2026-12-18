import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useMeta } from "@/api/hooks";
import type { Axis, StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { Volume3D } from "@/features/volume3d/Volume3D";
import { basename } from "@/lib/format";
import { takeStageFocus } from "@/lib/stageFocus";
import { DepthColumn } from "./DepthColumn";
import { fittedBox, orthoLayout, sliceLayout } from "./layout";
import { axisLength, missingAxesOf, uncalibratedAxes } from "./maths";
import { depthUnitsOf } from "@/lib/metrics";
import type { PlanesState } from "./planes";
import { PointerLine } from "./PointerLine";
import { Stage } from "./Stage";
import { ImageMarks, StackAlert, type Step } from "./StackFoot";
import { StageBar } from "./StageBar";
import { useElementSize } from "./useElementSize";
import { useFittedView } from "./useFittedView";
import { usePanePngSave } from "./usePanePngSave";
import { useStackThumbnail } from "./useStackThumbnail";
import { useOpenDefaults, usePeakSlice, useViewMode } from "./useStackState";
import { useChannelShortcuts } from "./useChannelShortcuts";
import { useViewerKeys } from "./useViewerKeys";
import s from "./Viewer.module.css";
import { StackLoading, useListedSize, useReadSpeed } from "./StackLoading";
import { StackError } from "./StackError";

/** The depth column's gap from the image, and its width (`--depth-col-w`, narrower under 1000 px). */
const DEPTH_GAP = 20;
const DEPTH_COL = 140;

/** How the row lays out its image and depth column: stacked at 300 % and 400 % zoom, else side by side with the column this wide, gap included. */
function rowShape(row: HTMLElement | null) {
  const style = row ? getComputedStyle(row) : null;
  return { stacked: style?.flexDirection === "column", depthRoom: (parseFloat(style?.getPropertyValue("--depth-col-w") ?? "") || DEPTH_COL) + DEPTH_GAP };
}

/**
 * The image's box in the row's `room`, and the depth column's height when it does not simply
 * match the image: at 300 % and 400 % zoom the row stacks (Viewer.module.css), and the column
 * goes under the image, the two sharing the height, rather than beside it.
 */
function stageBox(layout: Parameters<typeof fittedBox>[0], room: { width: number; height: number }, depth: boolean, { stacked, depthRoom }: ReturnType<typeof rowShape>) {
  if (stacked && depth) {
    const height = (room.height - DEPTH_GAP) / 2;
    return { box: fittedBox(layout, room.width, height), depthHeight: height };
  }
  return { box: fittedBox(layout, room.width - (depth ? depthRoom : 0), room.height), depthHeight: null };
}

/** The centre of Explore: the open stack, its name and view tools above it, its depth beside it. */
const KEYS_ID = "stage-keys";

/** What the viewer's keys do: the stage's description, so its name is the stack's name alone and the keys are read after it. */
const StageKeys = () => (
  <span id={KEYS_ID} hidden>
    Arrow keys step a slice, + and − zoom, F fits, O shows outlines, 1 to 9 channels.
  </span>
);

/** The 2D image as a focus stop for the viewer's keys, named for its stack, the keys its description. */
const imageFocus = (path: string) => ({
  tabIndex: 0,
  role: "group",
  "aria-roledescription": "image",
  "aria-label": basename(path),
  "aria-describedby": KEYS_ID,
});

export function Viewer() {
  const path = useApp((st) => st.stackPath);
  const meta = useMeta(path, true);
  const mountedAt = useRef(Date.now()).current;
  useReadSpeed(meta.isPending && !!path, meta.isSuccess, useListedSize(path ?? ""));
  if (!path) return null;
  // what was read before this view mounted is not drawn (no plane is asked for) until the stack answers again: it may be gone
  if (meta.isPending || (meta.isFetching && !meta.isError && meta.dataUpdatedAt < mountedAt)) return <StackLoading path={path} />;
  if (meta.isError) return <StackError path={path} error={meta.error} />;
  return <StackView key={meta.data.path} meta={meta.data} />;
}

/**
 * A stack opened from a place that goes away (the Library, the palette, a Home card) takes
 * focus on its image, or on the viewer in 3D, once shown: after the closing sheet's own focus
 * handling, so focus never lands on the page (WCAG 2.4.3). No cleanup: React's development
 * double run of an effect would cancel the one focus asked for.
 */
function useFocusWhenOpened(path: string, image: RefObject<HTMLElement>): RefObject<HTMLDivElement> {
  const viewer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!takeStageFocus()) return;
    window.setTimeout(() => {
      const to = image.current && image.current.tabIndex >= 0 ? image.current : viewer.current;
      to?.focus({ preventScroll: true });
    });
  }, [path, image]);
  return viewer;
}

/** The plane stepping of the current view: depth, or the side axis of a side-on slice. */
function stepOf(meta: StackMeta, axis: Axis): Step {
  const missing = missingAxesOf(meta);
  return { axis, length: axisLength(meta.shape, axis), umPerStep: meta.voxel_size_um["zyx".indexOf(axis)]!, pixels: missing.has(axis), slices: axis === "z" && depthUnitsOf(missing) === "slices" };
}

function StackView({ meta }: { meta: StackMeta }) {
  const flat = meta.shape[1] === 1;
  const { mode, axis, setMode, setAxis } = useViewMode(flat);
  const channels = useApp((st) => st.channels);
  const overlay = useApp((st) => st.overlay);
  const setOverlay = useApp((st) => st.setOverlay);
  const ortho = mode === "ortho";
  const [mip, setMip] = useState(false);

  usePeakSlice(meta, useOpenDefaults(meta));
  useStackThumbnail(meta);

  const layout = useMemo(() => (ortho ? orthoLayout(meta.shape, meta.voxel_size_um) : sliceLayout(meta.shape, meta.voxel_size_um, axis)), [ortho, axis, meta]);
  const step = stepOf(meta, ortho ? "z" : axis);
  const depth = mode !== "3d" && !mip && step.length > 1;
  const row = useRef<HTMLDivElement>(null);
  const room = useElementSize(row);
  const shape = rowShape(row.current);
  const { box, depthHeight } = mode === "3d" || !room ? { box: null, depthHeight: null } : stageBox(layout, room, depth, shape);
  const { root, view, fit, changeView, zoomBy } = useFittedView(layout, `${mode}|${axis}`, 0);

  const column = useFocusWhenOpened(meta.path, root);
  const space = useRef(false);
  const toggleOutlines = () => overlay && setOverlay({ ...overlay, visible: !overlay.visible });
  const channelKeys = useChannelShortcuts(meta.path);
  const plane = (a: Axis) => (setMode("slice"), setAxis(a));
  const solid = flat ? {} : { onMode: setMode, onPlane: plane, onMip: () => setMip((m) => !m) };
  const keys = { ...solid, onOutlines: toggleOutlines, onChannel: channelKeys.toggle, onAutoContrast: channelKeys.auto };
  useViewerKeys({ root: column, enabled: mode !== "3d", stepAxis: step.axis, stepLen: step.length, onFit: fit, onZoom: zoomBy, space, ...keys });

  const [status, setStatus] = useState<Pick<PlanesState, "loading" | "error">>({ loading: true, error: null });
  const { save, saving, saveError } = usePanePngSave(root, meta, layout, mip);
  const ready = channels.length === meta.shape[0];

  return (
    <div ref={column} className={s.viewer} tabIndex={-1} onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })}>
      <StageBar meta={meta} flat={flat} mode={mode} onMode={setMode} axis={axis} onAxis={setAxis} mip={mip} onMip={setMip} onOutlines={toggleOutlines} onZoom={zoomBy} onFit={fit} onSave={save} saving={saving} />
      <div ref={row} className={s.row}>
        <div
          ref={root}
          className={s.box}
          style={box ?? undefined}
          {...(mode === "3d" ? {} : imageFocus(meta.path))}
        >
          <StageKeys />
          {mode === "3d" ? (
            <Volume3D />
          ) : (
            ready && view && <Stage meta={meta} layout={layout} view={view} onView={changeView} onFit={fit} mip={mip} ortho={ortho} space={space} onStatus={setStatus} />
          )}
          {mode !== "3d" && <ImageMarks layout={layout} view={view} ortho={ortho} pixels={uncalibratedAxes(meta.voxel_size_source).has("x")} loading={status.loading && !status.error} />}
          {mode !== "3d" && <StackAlert channelCount={meta.shape[0]} stageError={status.error} saveError={saveError} />}
        </div>
        {depth && box && <DepthColumn step={step} height={depthHeight ?? box.height} />}
      </div>
      {/* in every view, so the layout does not jump when 3D opens */}
      <PointerLine meta={meta} withDepth={ortho || axis !== "z"} projection={mip && mode !== "3d" ? `Maximum projection of ${axisLength(meta.shape, layout.panes[0]!.axis)} slices` : null} />
    </div>
  );
}
