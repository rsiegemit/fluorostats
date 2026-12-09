import { useMemo, useRef, useState } from "react";
import { CircleAlert, FileStack, Microscope } from "lucide-react";
import { EmptyState, Kbd } from "@/components";
import { useMeta } from "@/api/hooks";
import type { Axis, StackMeta } from "@/api/types";
import { useApp, type ViewMode } from "@/app/store";
import { readRecent } from "@/features/jobs/paletteModel";
import { safeLocalStorage } from "@/lib/storage";
import { Volume3D } from "@/features/volume3d/Volume3D";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { basename, dirname } from "@/lib/format";
import { orthoLayout, sliceLayout, type Layout } from "./layout";
import { useKindLabel } from "@/lib/kindLabel";
import { overlayName } from "./overlayDisplay";
import { axisLength } from "./maths";
import type { PlanesState } from "./planes";
import { Stage } from "./Stage";
import { StackAlert, StackFoot, type Step } from "./StackFoot";
import { Toolbar } from "./Toolbar";
import { useFittedView } from "./useFittedView";
import { usePanePngSave } from "./usePanePngSave";
import { useOpenDefaults, useViewMode } from "./useStackState";
import { useViewerKeys } from "./useViewerKeys";
import type { View } from "./view";
import s from "./Viewer.module.css";
import { StackLoading, useListedSize, useReadSpeed } from "./StackLoading";

/** The centre of the Explore workspace: the open stack on black. */
export function Viewer() {
  const path = useApp((st) => st.stackPath);
  const meta = useMeta(path);
  useReadSpeed(meta.isPending && !!path, meta.isSuccess, useListedSize(path ?? ""));
  if (!path)
    return (
      <EmptyState icon={<Microscope size={22} strokeWidth={1.75} />} title="No stack open" action={<RecentStacks />}>
        Open a stack from the library on the left to see it here. Step through depth with the slider on the right edge or{" "}
        <Kbd>↑</Kbd> <Kbd>↓</Kbd>, zoom with the scroll wheel, and drag to move around.
      </EmptyState>
    );
  if (meta.isPending) return <StackLoading path={path} />;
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

/** A quiet key for the overlay: the found ink and what it marks. Shown in 3D and on single planes. */
function OverlayLegend({ mode, mip }: { mode: ViewMode; mip: boolean }) {
  const overlay = useApp((st) => st.overlay);
  const kindLabel = useKindLabel();
  const label = overlay ? overlayName(overlay, kindLabel) : null;
  if (!(overlay?.visible && label && (mode === "3d" || !mip))) return null;
  return (
    <div className={s.legend} title={label}>
      <span className={s.legendSwatch} aria-hidden="true" />
      <span className={s.legendText}>{label}</span>
    </div>
  );
}

interface StackToolbarProps {
  meta: StackMeta;
  flat: boolean;
  mip: boolean;
  onMip: (v: boolean) => void;
  layout: Layout;
  view: View | null;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onSave: () => void;
  saving: boolean;
}

/** The toolbar wired to the view mode, plane and analysis overlay in the store. */
function StackToolbar({ meta, flat, mip, onMip, layout, view, onZoom, onFit, onSave, saving }: StackToolbarProps) {
  const { mode, axis, setMode, setAxis } = useViewMode(flat);
  const overlay = useApp((st) => st.overlay);
  const setOverlay = useApp((st) => st.setOverlay);
  const [exporting, setExporting] = useState<"project" | "render" | null>(null);
  const zoomPct = view ? view.zoom * layout.panes[0]!.geo.umPerCol * 100 : 100;
  // a render starts from the 3D view's camera when it has moved
  const camera = exporting === "render" ? useApp.getState().camera3d : null;
  return (
    <>
      {exporting && <CommandDialog command={exporting} input={meta.path} channels={meta.channels} given={camera ?? undefined} onClose={() => setExporting(null)} />}
      <Toolbar
      mode={mode}
      onMode={setMode}
      axis={axis}
      onAxis={setAxis}
      flat={flat}
      mip={mip}
      onMip={onMip}
      overlay={overlay}
      onOverlay={() => overlay && setOverlay({ ...overlay, visible: !overlay.visible })}
      zoomPct={zoomPct}
      onZoom={onZoom}
      onFit={onFit}
      onSave={onSave}
      saving={saving}
      onExport={setExporting}
    />
    </>
  );
}

function StackView({ meta }: { meta: StackMeta }) {
  const flat = meta.shape[1] === 1;
  const { mode, axis } = useViewMode(flat);
  const channels = useApp((st) => st.channels);
  const ortho = mode === "ortho";
  const [mip, setMip] = useState(false);

  useOpenDefaults(meta);

  const layout = useMemo(
    () => (ortho ? orthoLayout(meta.shape, meta.voxel_size_um) : sliceLayout(meta.shape, meta.voxel_size_um, axis)),
    [ortho, axis, meta],
  );
  const { root, view, fit, changeView, zoomBy } = useFittedView(layout, `${mode}|${axis}`);

  const stepAxis: Axis = ortho ? "z" : axis;
  const step: Step = {
    axis: stepAxis,
    length: axisLength(meta.shape, stepAxis),
    umPerStep: meta.voxel_size_um["zyx".indexOf(stepAxis)]!,
  };
  const space = useRef(false);
  useViewerKeys({ root, enabled: mode !== "3d", stepAxis, stepLen: step.length, onFit: fit, onZoom: zoomBy, space });

  const [status, setStatus] = useState<Pick<PlanesState, "loading" | "error">>({ loading: true, error: null });
  const { save, saving, saveError } = usePanePngSave(root, meta, layout, mip);
  const ready = channels.length === meta.shape[0];

  return (
    <div ref={root} className={s.viewer} tabIndex={-1} onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })}>
      {mode === "3d" ? (
        <Volume3D />
      ) : (
        ready &&
        view && <Stage meta={meta} layout={layout} view={view} onView={changeView} onFit={fit} mip={mip} ortho={ortho} space={space} onStatus={setStatus} />
      )}

      <StackToolbar meta={meta} flat={flat} mip={mip} onMip={setMip} layout={layout} view={view} onZoom={zoomBy} onFit={fit} onSave={save} saving={saving} />

      <OverlayLegend mode={mode} mip={mip} />

      {mode !== "3d" && (
        <>
          <StackFoot meta={meta} layout={layout} view={view} step={step} mip={mip} loading={status.loading && !status.error} />
          <StackAlert channelCount={meta.shape[0]} stageError={status.error} saveError={saveError} />
        </>
      )}
    </div>
  );
}
