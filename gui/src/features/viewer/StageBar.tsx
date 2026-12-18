import { useRef, useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import { useFiles } from "@/api/hooks";
import { CommandDialog } from "@/features/commands/CommandDialog";
import type { Axis, StackMeta } from "@/api/types";
import { ActionMenu, IconButton, Popover, Segmented, Switch, Tooltip, type ActionItem } from "@/components";
import { useApp, type ViewMode } from "@/app/store";
import { positionText, stepStack } from "@/features/library/stackModel";
import { basename, dirname, fileStem, fmtNumber } from "@/lib/format";
import { SHORTCUTS } from "@/lib/shortcuts";
import { elidedPath } from "@/components/PathValue";
import { DisplayPanel } from "./DisplayPanel";
import { OBJECT_TOKENS, overlayKey, showsObjects, useFoundClassNames } from "./overlayDisplay";
import { api } from "@/api/client";
import { downloadUrl } from "@/lib/download";
import { host } from "@/lib/host";
import s from "./StageBar.module.css";
import { looksLikeBlank } from "@/lib/names";
import { folderStacks } from "@/lib/stacks";


interface StageBarProps {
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

/** "Gel A 1.5%" and " · 2 of 5": the folder and where the stack sits in it (the tail, which stays whole where the folder's
    name gives way, r38 app-real R3); and the stack after it (else before), to compare with. A dataset that opened past
    its first stack says so, with why in `note` (r37 desktop-window O2). */
function usePlace(path: string): { folder: string; tail: string; neighbour: string | null; note: string | null } {
  const note = useApp((st) => (st.startNote?.stack === path ? st.startNote.text : null));
  const folder = dirname(path);
  const { data } = useFiles(folder);
  const stacks = data ? folderStacks(data.entries) : [];
  const at = stacks.findIndex((e) => e.path === path);
  const paths = stacks.map((e) => e.path);
  const neighbour = at < 0 ? null : (stepStack(paths, path, 1) ?? stepStack(paths, path, -1));
  // counted as the dataset counts them: among the samples, the blank (no-dye) stacks apart
  const samples = paths.filter((p) => !looksLikeBlank(p));
  const counter = at < 0 ? "" : looksLikeBlank(path) ? "blank" : positionText(samples.indexOf(path), samples.length);
  return { folder: basename(folder), tail: [counter, note && "first stack passed over"].filter(Boolean).map((part) => ` · ${part}`).join(""), neighbour, note };
}

/** Fit the image to the window: a word, since a corners icon reads as full screen. */
export function FitButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return <IconButton size="sm" label={SHORTCUTS.fit.label} shortcut="fit" className={s.fit} icon={<span aria-hidden="true">Fit</span>} disabled={disabled} onClick={onClick} />;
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
        <button type="button" className={s.display} aria-label={`${channelsText(meta)}: Display`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={s.displayText}>{channelsText(meta)}</span>
          <ChevronDown {...ICON} aria-hidden="true" />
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

/** Marks the first item of a non-empty group after others with the hairline that starts a group. */
const grouped = (groups: ActionItem[][]): ActionItem[] =>
  groups.filter((g) => g.length > 0).flatMap((g, gi) => g.map((item, i) => ({ ...item, group: gi > 0 && i === 0 })));

/** The less frequent view actions in three groups: what is shown; zoom and saving; comparing and the analyses that write files. */
function moreItems(p: StageBarProps, onExport: (command: Export) => void, compare: ActionItem | null, labels: ActionItem | null): ActionItem[] {
  const twoD = p.mode !== "3d";
  const planes: { axis: Axis; id: "planeXY" | "planeXZ" | "planeYZ" }[] = [
    { axis: "z", id: "planeXY" },
    { axis: "y", id: "planeXZ" },
    { axis: "x", id: "planeYZ" },
  ];
  const plane = p.mode === "slice" && !p.flat ? planes.map((o) => ({ key: o.axis, label: SHORTCUTS[o.id].label, shortcut: o.id, checked: p.axis === o.axis, onSelect: () => p.onAxis(o.axis) })) : [];
  const shown: ActionItem[] = [...plane, ...(twoD && !p.flat ? [{ key: "mip", label: SHORTCUTS.projection.label, shortcut: "projection" as const, checked: p.mip, onSelect: () => p.onMip(!p.mip) }] : [])];
  const zoom: ActionItem[] = twoD
    ? [
        { key: "in", label: SHORTCUTS.zoomIn.label, shortcut: "zoomIn", onSelect: () => p.onZoom(1.25) },
        { key: "out", label: SHORTCUTS.zoomOut.label, shortcut: "zoomOut", onSelect: () => p.onZoom(1 / 1.25) },
        { key: "png", label: p.mode === "ortho" ? "Save the XY slice as PNG" : "Save view as PNG", onSelect: p.onSave, disabled: p.saving },
      ]
    : [];
  const analyses: ActionItem[] = [
    ...(compare ? [compare] : []),
    { key: "project", label: "Export panels…", onSelect: () => onExport("project") },
    ...(p.flat ? [] : [{ key: "render", label: "3D render…", onSelect: () => onExport("render") }]),
    ...(labels ? [labels] : []),
    { key: "validate", label: "Score against a ground truth…", onSelect: () => onExport("validate") },
  ];
  return grouped([shown, zoom, analyses]);
}

/** "Save object labels…": the objects the preview counted as a label image (TIFF, with the stack's voxel size), as a run's
    "Save the objects as label images" writes them; listed once a preview has run, off while it counted none. */
function labelsItem(meta: StackMeta, previewId: string | null, objects: number, partial = false): ActionItem {
  const save = () =>
    downloadUrl(api.labelsTifUrl(previewId!), `${fileStem(meta.name)}_labels.tif`).catch((err: unknown) =>
      void host.notify(`The object labels could not be saved: ${err instanceof Error ? err.message : String(err)}`, "error"),
    );
  // a preview of a central region holds only its part of the stack: never saved as though it were the whole
  if (partial) return { key: "labels", label: "Save object labels: preview the whole stack first", disabled: true, onSelect: () => undefined };
  return { key: "labels", label: "Save object labels…", disabled: !previewId || objects === 0, onSelect: () => void save() };
}

/** What the outlines show when the preview counted objects: everything found in one ink, or each object in its own. */
function OutlinesShow() {
  const overlay = useApp((st) => st.overlay);
  const setOverlay = useApp((st) => st.setOverlay);
  if (!overlay?.visible || !overlay.objects) return null;
  const objects = showsObjects(overlay);
  return (
    <>
      <Segmented
        size="sm"
        label="Outlines show"
        value={objects ? "objects" : "found"}
        onChange={(show) => setOverlay({ ...overlay, show })}
        options={[
          { value: "found", label: "Found", title: "Everything the analysis found, in one colour" },
          { value: "objects", label: "Objects", title: "Each counted object in its own colour, outlined; touching objects never share one" },
        ]}
      />
      {objects && (
        <p className={s.objectsKey}>
          <span className={s.inks} aria-hidden="true">
            {OBJECT_TOKENS.map((t) => (
              <span key={t} className={s.ink} style={{ background: `var(${t})` }} />
            ))}
          </span>
          {`${fmtNumber(overlay.objects, 0)} ${overlay.objects === 1 ? "object" : "objects"}`}
        </p>
      )}
    </>
  );
}

/** Why Outlines is off, or what it does. */
const outlinesTip = (preview: boolean, projection: boolean) =>
  !preview ? "Outlines appear once a preview has run" : projection ? "Outlines show on single slices only" : "Outline what the analysis found";

/** "Gel A 1.5% · 2 of 5": the folder's name gives way (an ellipsis, its whole name on hover) before the rest of the line does. */
function Place({ folder, tail, note }: { folder: string; tail: string; note: string | null }) {
  return (
    <p className={s.place}>
      <span className={s.placeFolder} title={folder}>
        {folder}
      </span>
      {tail && (
        <span className={s.placeTail} title={note ?? undefined}>
          {tail}
        </span>
      )}
    </p>
  );
}

/** Over the image: the stack's name and place on the left, the view's tools on the right. */
export function StageBar(p: StageBarProps) {
  const overlay = useApp((st) => st.overlay);
  const key = overlayKey(useFoundClassNames(overlay));
  const { folder, tail, neighbour, note } = usePlace(p.meta.path);
  const setCompare = useApp((st) => st.setCompare);
  const compare = neighbour ? { key: "compare", label: `Compare with ${fileStem(basename(neighbour))}`, onSelect: () => setCompare([p.meta.path, neighbour]) } : null;
  const [exporting, setExporting] = useState<Export | null>(null);
  // a render starts from the 3D view's camera when it has moved
  const camera = exporting === "render" ? useApp.getState().camera3d : null;
  return (
    <div className={s.bar}>
      {exporting && <CommandDialog command={exporting} input={p.meta.path} channels={p.meta.channels} given={camera ?? undefined} onClose={() => setExporting(null)} />}
      <div className={s.name}>
        <h1 className={s.title} title={elidedPath(p.meta.path, true)}>
          {fileStem(p.meta.name)}
        </h1>
        <Place folder={folder} tail={tail} note={note} />
      </div>
      <div className={s.tools} role="toolbar" aria-label="View">
        {!p.flat && (
          <Segmented
            size="sm"
            label="View mode"
            value={p.mode}
            onChange={p.onMode}
            options={[
              { value: "slice", label: "Slice", title: "One slice at a time", shortcut: "viewSlice" },
              { value: "ortho", label: "Side views", title: "The slice with its two side views", shortcut: "viewSides" },
              { value: "3d", label: "3D", title: "The whole stack as a volume", shortcut: "view3d" },
            ]}
          />
        )}
        {/* three groups that wrap as wholes: Fit and More stay with Channel, never alone on a line of their own */}
        {/* Outlines and Fit keep their places whether or not they apply, so nothing moves */}
        <div className={s.group}>
          <Tooltip content={outlinesTip(!!overlay, p.mip && p.mode !== "3d")} shortcut="outlines">
            <Switch label="Outlines" showLabel checked={!!overlay?.visible} disabled={!overlay || (p.mip && p.mode !== "3d")} onChange={p.onOutlines} />
          </Tooltip>
          <OutlinesShow />
          {overlay?.visible && key.length > 0 && (
            <ul className={s.key} aria-label="Outline colours">
              {key.map((c) => (
                <li key={c.name}>
                  <span className={s.swatch} style={{ background: c.swatch }} aria-hidden="true" />
                  {c.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={s.group}>
          <DisplayButton meta={p.meta} />
          <FitButton disabled={p.mode === "3d"} onClick={p.onFit} />
          <ActionMenu label="More view actions" icon={<MoreHorizontal {...ICON_LG} />} items={moreItems(p, setExporting, compare, overlay?.objects !== undefined ? labelsItem(p.meta, overlay.previewId, overlay.objects, overlay.partial) : null)} />
        </div>
      </div>
    </div>
  );
}
