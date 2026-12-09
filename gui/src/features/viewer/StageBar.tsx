import { useRef, useState } from "react";
import { ChevronDown, Maximize, MoreHorizontal } from "lucide-react";
import { useFiles } from "@/api/hooks";
import { CommandDialog } from "@/features/commands/CommandDialog";
import type { Axis, StackMeta } from "@/api/types";
import { ActionMenu, IconButton, Popover, Segmented, Switch, Tooltip, type ActionItem } from "@/components";
import { useApp, type ViewMode } from "@/app/store";
import { folderStacks, positionText, stepStack } from "@/features/library/stackModel";
import { basename, dirname, fileStem } from "@/lib/format";
import { SHORTCUTS } from "@/lib/shortcuts";
import { DisplayPanel } from "./DisplayPanel";
import s from "./StageBar.module.css";

const ICON = { size: 16, strokeWidth: 1.75 } as const;

export interface StageBarProps {
  meta: StackMeta;
  flat: boolean;
  mode: ViewMode;
  onMode: (m: ViewMode) => void;
  axis: Axis;
  onAxis: (a: Axis) => void;
  mip: boolean;
  onMip: (v: boolean) => void;
  onOutlines: () => void;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onSave: () => void;
  saving: boolean;
}

type Export = "project" | "render" | "validate";

/** "ALMA 1.5%, second of five stacks": the folder and where the stack sits in it; and the stack after it (else before), to compare with. */
function usePlace(path: string): { place: string; neighbour: string | null } {
  const folder = dirname(path);
  const { data } = useFiles(folder);
  const stacks = data ? folderStacks(data.entries) : [];
  const at = stacks.findIndex((e) => e.path === path);
  const paths = stacks.map((e) => e.path);
  const neighbour = at < 0 ? null : (stepStack(paths, path, 1) ?? stepStack(paths, path, -1));
  return { place: at < 0 ? basename(folder) : `${basename(folder)}, ${positionText(at, stacks.length)}`, neighbour };
}

/** The channels as the display button names them: the one channel's name, or how many. */
function channelsText(meta: StackMeta): string {
  const n = meta.shape[0];
  return n === 1 ? (meta.channels[0]?.name ?? "Channel") : `${n} channels`;
}

/** The display settings (channels, colours, contrast) in a popover under their button. */
export function DisplayButton({ meta }: { meta: StackMeta }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <span ref={anchor}>
      <Tooltip content="Channels, colours and contrast">
        <button type="button" className={s.display} aria-label="Display" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={s.displayText}>{channelsText(meta)}</span>
          <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Tooltip>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label="Display" className={s.displayPanel}>
          <DisplayPanel />
        </Popover>
      )}
    </span>
  );
}

/** The less frequent view actions: the plane, the projection, zoom, comparing, saving and exports. */
function moreItems(p: StageBarProps, onExport: (command: Export) => void, compare: ActionItem | null): ActionItem[] {
  const twoD = p.mode !== "3d";
  const planes: { axis: Axis; label: string }[] = [
    { axis: "z", label: "Look down (XY)" },
    { axis: "y", label: "Side view along X (XZ)" },
    { axis: "x", label: "Side view along Y (YZ)" },
  ];
  const plane = p.mode === "slice" && !p.flat ? planes.map((o) => ({ key: o.axis, label: o.label, checked: p.axis === o.axis, onSelect: () => p.onAxis(o.axis) })) : [];
  const view: ActionItem[] = twoD
    ? [
        ...(p.flat ? [] : [{ key: "mip", label: "Maximum projection", checked: p.mip, onSelect: () => p.onMip(!p.mip), group: plane.length > 0 }]),
        { key: "in", label: SHORTCUTS.zoomIn.label, onSelect: () => p.onZoom(1.25), group: true },
        { key: "out", label: SHORTCUTS.zoomOut.label, onSelect: () => p.onZoom(1 / 1.25) },
        { key: "png", label: p.mode === "ortho" ? "Save the XY plane as PNG" : "Save view as PNG", onSelect: p.onSave, disabled: p.saving, group: true },
      ]
    : [];
  const exports: ActionItem[] = [
    { key: "project", label: "Export panels…", onSelect: () => onExport("project"), group: twoD || !!compare },
    ...(p.flat ? [] : [{ key: "render", label: "3D render…", onSelect: () => onExport("render") }]),
    { key: "validate", label: "Score against a ground truth…", onSelect: () => onExport("validate") },
  ];
  return [...plane, ...view, ...(compare ? [compare] : []), ...exports];
}

/** Why Outlines is off, or what it does. */
const outlinesTip = (preview: boolean, projection: boolean) =>
  !preview ? "Outlines appear once a preview has run" : projection ? "Outlines show on single planes only" : "Outline what the analysis found";

/** Over the image: the stack's name and place on the left, the view's tools on the right. */
export function StageBar(p: StageBarProps) {
  const overlay = useApp((st) => st.overlay);
  const { place, neighbour } = usePlace(p.meta.path);
  const setCompare = useApp((st) => st.setCompare);
  const compare = neighbour ? { key: "compare", label: `Compare with ${fileStem(basename(neighbour))}`, onSelect: () => setCompare([p.meta.path, neighbour]), group: true } : null;
  const [exporting, setExporting] = useState<Export | null>(null);
  // a render starts from the 3D view's camera when it has moved
  const camera = exporting === "render" ? useApp.getState().camera3d : null;
  return (
    <div className={s.bar}>
      {exporting && <CommandDialog command={exporting} input={p.meta.path} channels={p.meta.channels} given={camera ?? undefined} onClose={() => setExporting(null)} />}
      <div className={s.name}>
        <h1 className={s.title} title={p.meta.path}>
          {fileStem(p.meta.name)}
        </h1>
        <p className={s.place}>{place}</p>
      </div>
      <div className={s.tools} role="toolbar" aria-label="View">
        {!p.flat && (
          <Segmented
            size="sm"
            label="View mode"
            value={p.mode}
            onChange={p.onMode}
            options={[
              { value: "slice", label: "Slice", title: "One plane at a time", shortcut: "viewSlice" },
              { value: "ortho", label: "Side views", title: "The plane with its two side views", shortcut: "viewSides" },
              { value: "3d", label: "3D", title: "The whole stack as a volume", shortcut: "view3d" },
            ]}
          />
        )}
        {/* Outlines and Fit keep their places whether or not they apply, so nothing moves */}
        <Tooltip content={outlinesTip(!!overlay, p.mip && p.mode !== "3d")} shortcut="outlines">
          <Switch label="Outlines" showLabel checked={!!overlay?.visible} disabled={!overlay || (p.mip && p.mode !== "3d")} onChange={p.onOutlines} />
        </Tooltip>
        <DisplayButton meta={p.meta} />
        <IconButton size="sm" label={SHORTCUTS.fit.label} shortcut="fit" icon={<Maximize {...ICON} />} disabled={p.mode === "3d"} onClick={p.onFit} />
        <ActionMenu label="More view actions" icon={<MoreHorizontal {...ICON} />} items={moreItems(p, setExporting, compare)} />
      </div>
    </div>
  );
}
