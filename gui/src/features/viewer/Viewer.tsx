import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, FileStack, Microscope } from "lucide-react";
import { EmptyState, Kbd, Notice, Spinner } from "@/components";
import { useMeta } from "@/api/hooks";
import type { Axis, StackMeta } from "@/api/types";
import { defaultChannels, useApp } from "@/app/store";
import { readRecent, safeLocalStorage } from "@/features/jobs/paletteModel";
import { Volume3D } from "@/features/volume3d/Volume3D";
import { basename, dirname } from "@/lib/format";
import { DepthSlider } from "./DepthSlider";
import { savePanePng } from "./exportPng";
import { orthoLayout, sliceLayout } from "./layout";
import { overlayLabel } from "./overlayLabel";
import { axisLength, niceScaleBar } from "./maths";
import type { PlanesState } from "./planes";
import { Stage } from "./Stage";
import { Toolbar } from "./Toolbar";
import { useViewerKeys } from "./useViewerKeys";
import { fitView, zoomAt, type View } from "./view";
import s from "./Viewer.module.css";

/** The centre of the Explore workspace: the open stack on black. */
export function Viewer() {
  const path = useApp((st) => st.stackPath);
  const meta = useMeta(path);
  if (!path)
    return (
      <EmptyState icon={<Microscope size={22} strokeWidth={1.75} />} title="No stack open" action={<RecentStacks />}>
        Open a stack from the library on the left to see it here. Step through depth with the slider on the right edge or{" "}
        <Kbd>↑</Kbd> <Kbd>↓</Kbd>, zoom with the scroll wheel, and drag to move around.
      </EmptyState>
    );
  if (meta.isPending)
    return (
      <div className={s.status} role="status">
        <Spinner size={18} />
        <span>Reading {basename(path)}</span>
        <span className={s.statusHint}>Large stacks can take several seconds the first time.</span>
      </div>
    );
  if (meta.isError)
    return (
      <EmptyState icon={<CircleAlert size={22} strokeWidth={1.75} />} title={`${basename(path)} could not be opened`}>
        {meta.error.message}. Check that the file is a supported microscope format and has finished copying, then open it again.
      </EmptyState>
    );
  return <StackView key={meta.data.path} meta={meta.data} />;
}

const RECENT_SHOWN = 5;

/** Quick links to the stacks opened last (the command palette's list). */
function RecentStacks() {
  const openStack = useApp((st) => st.openStack);
  const [recent] = useState(() => readRecent(safeLocalStorage()).slice(0, RECENT_SHOWN));
  if (recent.length === 0) return null;
  return (
    <nav className={s.recent} aria-labelledby="recent-stacks">
      <h4 id="recent-stacks" className={s.recentTitle}>
        Recent stacks
      </h4>
      <ul className={s.recentList}>
        {recent.map((p) => (
          <li key={p}>
            <button type="button" className={s.recentItem} title={p} onClick={() => openStack(p)}>
              <FileStack size={14} strokeWidth={1.75} aria-hidden="true" className={s.recentIcon} />
              <span className={s.recentName}>{basename(p)}</span>
              <span className={s.recentDir}>{basename(dirname(p))}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A quiet key for the overlay: the found ink and what it marks. */
function OverlayLegend({ label }: { label: string }) {
  return (
    <div className={s.legend} title={label}>
      <span className={s.legendSwatch} aria-hidden="true" />
      <span className={s.legendText}>{label}</span>
    </div>
  );
}

const STEP_LABEL: Record<Axis, string> = { z: "z", y: "y", x: "x" };

function StackView({ meta }: { meta: StackMeta }) {
  const [nc, nz] = meta.shape;
  const flat = nz === 1;
  const channels = useApp((st) => st.channels);
  const setChannels = useApp((st) => st.setChannels);
  const storeMode = useApp((st) => st.viewMode);
  const setMode = useApp((st) => st.setViewMode);
  const storeAxis = useApp((st) => st.axis);
  const setAxis = useApp((st) => st.setAxis);
  const index = useApp((st) => st.index);
  const setIndex = useApp((st) => st.setIndex);
  const overlay = useApp((st) => st.overlay);
  const setOverlay = useApp((st) => st.setOverlay);
  const overlayText = overlay ? overlayLabel(overlay) : null;

  const mode = flat ? "slice" : storeMode;
  const axis: Axis = flat ? "z" : storeAxis;
  const ortho = mode === "ortho";
  const [mip, setMip] = useState(false);

  // On open: one display setting per channel, every index in the middle.
  useEffect(() => {
    if (useApp.getState().channels.length !== nc) setChannels(defaultChannels(nc));
    const [, z, y, x] = meta.shape;
    setIndex("z", Math.floor(z / 2));
    setIndex("y", Math.floor(y / 2));
    setIndex("x", Math.floor(x / 2));
  }, [meta, nc, setChannels, setIndex]);

  const layout = useMemo(
    () => (ortho ? orthoLayout(meta.shape, meta.voxel_size_um) : sliceLayout(meta.shape, meta.voxel_size_um, axis)),
    [ortho, axis, meta],
  );

  // View: refit whenever the layout changes or the window resizes while fitted.
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const fitted = useRef(true);
  useEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = useCallback(() => {
    if (!size) return;
    fitted.current = true;
    setView(fitView(layout.width, layout.height, size.w, size.h, 56));
  }, [layout, size]);
  const layoutKey = `${mode}|${axis}`;
  const lastKey = useRef("");
  useEffect(() => {
    if (lastKey.current !== layoutKey || fitted.current) fit();
    lastKey.current = layoutKey;
  }, [layoutKey, fit]);
  const changeView = useCallback((v: View) => {
    fitted.current = false;
    setView(v);
  }, []);
  const zoomBy = useCallback(
    (f: number) => size && view && changeView(zoomAt(view, f, size.w / 2, size.h / 2)),
    [size, view, changeView],
  );

  const stepAxis: Axis = ortho ? "z" : axis;
  const stepLen = axisLength(meta.shape, stepAxis);
  const umPerStep = meta.voxel_size_um["zyx".indexOf(stepAxis)]!;
  const space = useRef(false);
  useViewerKeys({
    root,
    enabled: mode !== "3d",
    stepAxis,
    stepLen,
    onFit: fit,
    onZoom: zoomBy,
    space,
  });

  const [status, setStatus] = useState<Pick<PlanesState, "loading" | "error">>({ loading: true, error: null });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    const stem = meta.name.replace(/\.[^.]+$/, "");
    const p0 = layout.panes[0]!;
    const where = mip ? `${p0.geo.colAxis}${p0.geo.rowAxis}-max-projection` : `${p0.axis}${index[p0.axis] + 1}`;
    try {
      await savePanePng(root.current!, p0, `${stem}_${where}.png`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const ready = channels.length === nc;
  const pane0 = layout.panes[0]!;
  const bar = view ? niceScaleBar(1 / view.zoom, 132) : null;
  const zoomPct = view ? view.zoom * pane0.geo.umPerCol * 100 : 100;
  const noneVisible = ready && !channels.some((c) => c.visible);

  return (
    <div ref={root} className={s.viewer} tabIndex={-1} onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })}>
      {mode === "3d" ? (
        <Volume3D />
      ) : (
        ready &&
        view && (
          <Stage
            meta={meta}
            layout={layout}
            view={view}
            onView={changeView}
            onFit={fit}
            mip={mip}
            ortho={ortho}
            space={space}
            onStatus={setStatus}
          />
        )
      )}

      <Toolbar
        mode={mode}
        onMode={setMode}
        axis={axis}
        onAxis={setAxis}
        flat={flat}
        mip={mip}
        onMip={setMip}
        overlay={overlay}
        onOverlay={() => overlay && setOverlay({ ...overlay, visible: !overlay.visible })}
        zoomPct={zoomPct}
        onZoom={zoomBy}
        onFit={fit}
        onSave={save}
        saving={saving}
      />

      {overlay?.visible && overlayText && (mode === "3d" || !mip) && <OverlayLegend label={overlayText} />}

      {mode !== "3d" && (
        <>
          {!mip && stepLen > 1 && (
            <DepthSlider
              axis={stepAxis}
              length={stepLen}
              value={Math.min(index[stepAxis], stepLen - 1)}
              umPerStep={umPerStep}
              onChange={(i) => setIndex(stepAxis, i)}
            />
          )}
          <div className={s.foot}>
            {bar && (
              <div className={s.scalebar} aria-label={`Scale bar ${bar.label}`}>
                <span className={s.scalebarLabel}>{bar.label}</span>
                <span className={s.scalebarBar} style={{ width: bar.px }} />
              </div>
            )}
            <span className={s.where}>
              {mip
                ? `Maximum projection of ${axisLength(meta.shape, pane0.axis)} planes`
                : stepLen > 1
                  ? `${STEP_LABEL[stepAxis]} ${index[stepAxis] + 1} of ${stepLen}, ${(index[stepAxis] * umPerStep).toFixed(1)} µm`
                  : "Single plane"}
            </span>
            {status.loading && !status.error && <Spinner size={14} className={s.footSpin} />}
          </div>
          {(status.error || saveError || noneVisible) && (
            <div className={s.alert}>
              {status.error ? (
                <Notice tone="error" title="This plane could not be shown">
                  {status.error.message}. Try another plane, or reopen the stack from the library.
                </Notice>
              ) : saveError ? (
                <Notice tone="error" title="The PNG was not saved">
                  {saveError}
                </Notice>
              ) : (
                <Notice tone="info">All channels are hidden. Turn one on in the Display tab.</Notice>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
