import { Box, ImageDown, Images, Layers, Maximize, ScanEye, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton, Segmented } from "@/components";
import type { Axis } from "@/api/types";
import type { ViewMode } from "@/app/store";
import { SHORTCUTS } from "@/lib/shortcuts";
import s from "./Viewer.module.css";

const ICON = { size: 16, strokeWidth: 1.75 } as const;

interface Props {
  mode: ViewMode;
  onMode: (m: ViewMode) => void;
  axis: Axis;
  onAxis: (a: Axis) => void;
  flat: boolean;
  mip: boolean;
  onMip: (v: boolean) => void;
  overlay: { visible: boolean } | null;
  onOverlay: () => void;
  zoomPct: number;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onSave: () => void;
  saving: boolean;
  /** Open the panels or 3D render export for the open stack. */
  onExport: (command: "project" | "render") => void;
}

/** The view-mode and plane selectors. */
function ViewSelectors(p: Pick<Props, "mode" | "onMode" | "axis" | "onAxis" | "flat">) {
  return (
    <>
      {!p.flat && (
        <Segmented
          size="sm"
          label="View mode"
          value={p.mode}
          onChange={p.onMode}
          options={[
            { value: "slice", label: "Slice", title: "One plane at a time" },
            { value: "ortho", label: "Orthogonal", title: "XY with XZ and YZ cross-sections" },
            { value: "3d", label: "3D", title: "Volume rendering" },
          ]}
        />
      )}
      {p.mode === "slice" && !p.flat && (
        <Segmented
          size="sm"
          label="Plane"
          value={p.axis}
          onChange={p.onAxis}
          options={[
            { value: "z", label: "XY", title: "Looking down: one depth at a time" },
            { value: "y", label: "XZ", title: "Side view along X" },
            { value: "x", label: "YZ", title: "Side view along Y" },
          ]}
        />
      )}
    </>
  );
}

/** Maximum projection and analysis overlay toggles. */
function ProjectionTools(p: Pick<Props, "flat" | "mip" | "onMip" | "overlay" | "onOverlay">) {
  return (
    <>
      {!p.flat && <span className={s.sep} />}
      {!p.flat && (
        <IconButton
          size="sm"
          label={p.mip ? "Show single planes" : "Maximum projection"}
          icon={<Layers {...ICON} />}
          active={p.mip}
          onClick={() => p.onMip(!p.mip)}
        />
      )}
      {p.overlay && (
        <IconButton
          size="sm"
          label={p.mip ? "Analysis overlay (shown on single planes only)" : p.overlay.visible ? "Hide what the analysis found" : "Show what the analysis found"}
          icon={<ScanEye {...ICON} />}
          active={p.overlay.visible && !p.mip}
          disabled={p.mip}
          onClick={p.onOverlay}
        />
      )}
    </>
  );
}

/** Zoom out / readout / zoom in, and fit to window. */
function ZoomTools(p: Pick<Props, "zoomPct" | "onZoom" | "onFit">) {
  return (
    <>
      {/* Dropped on a narrow canvas; the wheel and − / + keys still zoom. */}
      <span className={s.zoomGroup}>
        <IconButton size="sm" label={SHORTCUTS.zoomOut.label} shortcut="zoomOut" icon={<ZoomOut {...ICON} />} onClick={() => p.onZoom(1 / 1.25)} />
        <span className={s.zoom} aria-label="Zoom" title="Screen pixels per image pixel">
          {p.zoomPct >= 10 ? Math.round(p.zoomPct) : p.zoomPct.toFixed(1)}%
        </span>
        <IconButton size="sm" label={SHORTCUTS.zoomIn.label} shortcut="zoomIn" icon={<ZoomIn {...ICON} />} onClick={() => p.onZoom(1.25)} />
      </span>
      <IconButton size="sm" label={SHORTCUTS.fit.label} shortcut="fit" icon={<Maximize {...ICON} />} onClick={p.onFit} />
    </>
  );
}

/** Figure exports of the open stack, run as jobs: projection panels, and (for a z-stack) a 3D render. */
function ExportTools(p: Pick<Props, "flat" | "onExport">) {
  return (
    <>
      <span className={s.sep} />
      <IconButton size="sm" label="Export panels…" icon={<Images {...ICON} />} onClick={() => p.onExport("project")} />
      {!p.flat && <IconButton size="sm" label="3D render…" icon={<Box {...ICON} />} onClick={() => p.onExport("render")} />}
    </>
  );
}

/** The quiet floating toolbar over the canvas. */
export function Toolbar(p: Props) {
  const twoD = p.mode !== "3d";
  return (
    <div className={s.toolbar} role="toolbar" aria-label="View">
      <ViewSelectors mode={p.mode} onMode={p.onMode} axis={p.axis} onAxis={p.onAxis} flat={p.flat} />
      {twoD && (
        <>
          <ProjectionTools flat={p.flat} mip={p.mip} onMip={p.onMip} overlay={p.overlay} onOverlay={p.onOverlay} />
          <span className={s.sep} />
          <ZoomTools zoomPct={p.zoomPct} onZoom={p.onZoom} onFit={p.onFit} />
          <span className={s.sep} />
          <IconButton
            size="sm"
            label={p.mode === "ortho" ? "Save the XY plane as PNG" : "Save view as PNG"}
            icon={<ImageDown {...ICON} />}
            disabled={p.saving}
            aria-busy={p.saving || undefined}
            onClick={p.onSave}
          />
        </>
      )}
      <ExportTools flat={p.flat} onExport={p.onExport} />
    </div>
  );
}
