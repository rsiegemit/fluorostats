import { useEffect, useMemo, useRef } from "react";
import { useMeta } from "@/api/hooks";
import type { StackMeta } from "@/api/types";
import { defaultChannels, useApp } from "@/app/store";
import { Button, focusOnPress, Tooltip } from "@/components";
import { fmtNumber } from "@/lib/format";
import { SHORTCUTS, typingIn } from "@/lib/shortcuts";
import { cssVar } from "@/lib/color";
import { compareFolders, compareGrid, compareWidth, paneName, railOrder } from "./compareModel";
import { ComparePane } from "./ComparePane";
import { sliceLayout } from "./layout";
import { StackError } from "./StackError";
import { StackLoading } from "./StackLoading";
import { DisplayButton, FitButton } from "./StageBar";
import { useChannelShortcuts } from "./useChannelShortcuts";
import { useFittedView } from "./useFittedView";
import { useElementSize } from "./useElementSize";
import { useViewerKeys } from "./useViewerKeys";
import s from "./CompareView.module.css";
import b from "./StageBar.module.css";

/** Escape ends the comparison, unless a field, menu or dialog has the key. */
function useEndKey(end: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || typingIn(e.target)) return;
      if (e.target instanceof HTMLElement && e.target.closest("[role='dialog'], [role='menu']")) return;
      end();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [end]);
}

/** Two to four stacks side by side, at one depth, zoom and contrast: the open stack's Display sets every pane. */
export function CompareView() {
  const paths = useApp((st) => st.compare);
  const meta = useMeta(paths[0] ?? null);
  if (meta.isPending) return <StackLoading path={paths[0] ?? ""} />;
  if (meta.isError) return <StackError path={paths[0] ?? ""} error={meta.error} />;
  return <Comparison key={meta.data.path} meta={meta.data} paths={paths} />;
}

function Comparison({ meta, paths }: { meta: StackMeta; paths: string[] }) {
  const setCompare = useApp((st) => st.setCompare);
  const end = useMemo(() => () => setCompare([]), [setCompare]);
  const layout = useMemo(() => sliceLayout(meta.shape, meta.voxel_size_um, "z"), [meta]);
  const { root, view, fit, changeView, zoomBy } = useFittedView(layout, `compare|${paths.length}`, 0);
  const column = useRef<HTMLDivElement>(null);
  const space = useRef(false);
  const nz = meta.shape[1];
  useSharedChannels(meta);
  const channelKeys = useChannelShortcuts(meta.path);
  useViewerKeys({ root: column, enabled: true, stepAxis: "z", stepLen: nz, onFit: fit, onZoom: zoomBy, space, onChannel: channelKeys.toggle, onAutoContrast: channelKeys.auto });
  useEndKey(end);
  const area = useRef<HTMLDivElement>(null);
  const room = useElementSize(area);
  const grid = compareGrid(paths.length, room, layout.width / layout.height);
  // the panes narrowed to their images (each under its name row), centred in the room
  const width = compareWidth(room, grid, layout.width / layout.height, parseFloat(cssVar("--row")) || 0);
  // the panes in the rail's order; the stack opened first keeps the display, the frame and the bold name
  const shown = railOrder(paths);
  const last = shown[shown.length - 1];

  return (
    <div ref={column} className={s.compare} tabIndex={-1} onPointerDown={(e) => e.currentTarget.focus({ preventScroll: true })}>
      <div className={b.bar}>
        <div className={b.name}>
          <h1 className={b.title}>Comparing {paths.length} stacks</h1>
          <p className={b.place}>{compareFolders(paths)}</p>
        </div>
        <div className={b.tools} role="toolbar" aria-label="View">
          <DisplayButton meta={meta} />
          <FitButton onClick={fit} />
          <Tooltip content={SHORTCUTS.compareEnd.label} shortcut="compareEnd">
            <Button size="sm" variant="secondary" onClick={end}>
              Done
            </Button>
          </Tooltip>
        </div>
      </div>
      <div ref={area} className={s.room}>
        <div className={s.grid} style={{ width: width ?? undefined, gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}>
          {shown.map((p) => (
            <ComparePane key={p} path={p} name={paneName(p, paths[0]!)} open={p === paths[0]} view={view} onView={changeView} space={space} frame={p === paths[0] ? root : undefined} scale={p === last} />
          ))}
          {/* a grid's last row short of panes ends in the panes' own ground, never a block of the hairlines' colour */}
          {Array.from({ length: grid.columns * grid.rows - shown.length }, (_, i) => (
            <div key={`empty-${i}`} className={s.cell} aria-hidden="true" />
          ))}
        </div>
      </div>
      <CompareDepth nz={nz} umPerPlane={meta.voxel_size_um[0]} />
    </div>
  );
}

/** Every pane takes the open stack's display settings; set them up when the comparison opens before the stack was shown. */
function useSharedChannels(meta: StackMeta) {
  const setChannels = useApp((st) => st.setChannels);
  const nc = meta.shape[0];
  useEffect(() => {
    if (useApp.getState().channels.length !== nc) setChannels(defaultChannels(nc, meta.channels.map((c) => c.name)));
  }, [nc, meta, setChannels]);
}

/** Under the panes: the shared plane as a slider, and where it is. */
function CompareDepth({ nz, umPerPlane }: { nz: number; umPerPlane: number }) {
  const z = useApp((st) => st.index.z);
  const setIndex = useApp((st) => st.setIndex);
  const at = Math.min(z, nz - 1);
  return (
    <div className={s.depth}>
      <input
        type="range"
        className={s.slider}
        aria-label="Slice"
        aria-valuetext={`Slice ${at + 1} of ${nz}`}
        min={0}
        max={Math.max(0, nz - 1)}
        step={1}
        value={at}
        disabled={nz < 2}
        onPointerUp={focusOnPress}
        onChange={(e) => setIndex("z", Number(e.target.value))}
      />
      <span className={s.depthText}>
        Plane {at + 1} of {nz}, {fmtNumber(at * umPerPlane)} µm deep
      </span>
    </div>
  );
}
