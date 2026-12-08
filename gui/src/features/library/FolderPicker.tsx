import { useEffect, useMemo, useState } from "react";
import { Check, CornerLeftUp, X } from "lucide-react";
import type { Entry } from "@/api/types";
import { useFiles, useRoots } from "@/api/hooks";
import { Button, EmptyState, IconButton, Notice, Skeleton } from "@/components";
import { basename } from "@/lib/format";
import { FileList } from "./FileList";
import { breadcrumbs, recallFolder, RECOGNISED_FORMATS, rememberFolder, rootOf, sortEntries } from "./libraryModel";
import s from "./FolderPicker.module.css";

type Mode =
  | { kind: "folder"; onPick: (path: string) => void; action?: string }
  | { kind: "stacks"; onPick: (paths: string[]) => void }
  | { kind: "stack"; onPick: (path: string) => void };

interface FolderPickerProps {
  title: string;
  mode: Mode;
  /** Where to start; else the folder last browsed, else the first allowed folder. */
  start?: string | null;
  onCancel: () => void;
  /** Taller list for a page-level picker. */
  tall?: boolean;
}

/** The folder being browsed, what is ticked in it, and the listing of its folders (and stacks). */
function useBrowse(start: string | null | undefined, stacksOnly: boolean) {
  const roots = useRoots();
  const rootList = useMemo(() => roots.data?.roots ?? [], [roots.data]);
  const [folder, setFolder] = useState<string | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);

  useEffect(() => {
    if (folder || !rootList.length) return;
    const wanted = [start, recallFolder()].find((p): p is string => !!p && !!rootOf(p, rootList));
    setFolder(wanted ?? rootList[0]!);
  }, [folder, rootList, start]);

  const files = useFiles(folder);
  const root = folder ? rootOf(folder, rootList) ?? folder : null;
  const [tookFocus, setTookFocus] = useState(false);
  const go = (p: string) => {
    setTookFocus(true);
    setFolder(p);
    setTicked([]);
    rememberFolder(p);
  };
  const up = () => files.data?.parent && go(files.data.parent);

  const entries = useMemo(
    () => sortEntries((files.data?.entries ?? []).filter((e) => e.kind === "folder" || (stacksOnly ? e.kind === "volume" : false))),
    [files.data, stacksOnly],
  );
  const volumes = entries.filter((e) => e.kind === "volume").map((e) => e.path);
  const crumbs = folder && root ? breadcrumbs(folder, root) : [];

  return { folder, ticked, setTicked, files, tookFocus, go, up, entries, volumes, crumbs };
}

type Browse = ReturnType<typeof useBrowse>;

/** An inline browser of the allowed folders for choosing a folder or stacks. */
export function FolderPicker({ title, mode, start, onCancel, tall }: FolderPickerProps) {
  const browse = useBrowse(start, mode.kind !== "folder");
  const { go, setTicked } = browse;

  const open = (e: Entry) => {
    if (e.kind === "folder") return go(e.path);
    if (mode.kind === "stack") return mode.onPick(e.path);
    if (mode.kind === "stacks") setTicked((t) => (t.includes(e.path) ? t.filter((p) => p !== e.path) : [...t, e.path]));
  };

  return (
    <div
      className={s.picker}
      role="group"
      aria-label={title}
      onKeyDown={(ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className={s.head}>
        <strong className={s.title}>{title}</strong>
        <IconButton size="sm" label="Close" icon={<X size={14} strokeWidth={1.75} />} onClick={onCancel} />
      </div>
      <PickerPath browse={browse} />
      <div className={s.list} style={{ maxHeight: tall ? 360 : 240 }}>
        <PickerList browse={browse} mode={mode} onOpen={open} />
      </div>
      <PickerFoot browse={browse} mode={mode} onCancel={onCancel} />
    </div>
  );
}

/** The "up one folder" button and the breadcrumbs of the folder being browsed. */
function PickerPath({ browse: { files, up, go, crumbs } }: { browse: Browse }) {
  return (
    <div className={s.path}>
      <IconButton size="sm" label="Up one folder" icon={<CornerLeftUp size={14} strokeWidth={1.75} />} disabled={!files.data?.parent} onClick={up} />
      <span className={s.crumbs}>
        {crumbs.map((c, i) => (
          <span key={c.path}>
            {i > 0 && <span className={s.sep}>/</span>}
            {i < crumbs.length - 1 ? (
              <button type="button" className={s.crumb} onClick={() => go(c.path)}>
                {c.name}
              </button>
            ) : (
              <span className={s.here}>{c.name}</span>
            )}
          </span>
        ))}
      </span>
    </div>
  );
}

/** The folder's listing: loading, failed, empty or the keyboard-driven list. */
function PickerList({ browse, mode, onOpen }: { browse: Browse; mode: Mode; onOpen: (e: Entry) => void }) {
  const { folder, files, entries, ticked, tookFocus, up } = browse;
  const stacksOnly = mode.kind !== "folder";
  if (files.isError)
    return (
      <div className={s.pad}>
        <Notice tone="error" title="This folder could not be listed">
          {files.error.message}
        </Notice>
      </div>
    );
  if (files.isPending)
    return (
      <div className={s.skeletons}>
        {[80, 64, 72, 58].map((w) => (
          <Skeleton key={w} width={`${w}%`} height={14} />
        ))}
      </div>
    );
  if (entries.length === 0)
    return (
      <EmptyState title={stacksOnly ? "No stacks here" : "No folders inside"}>
        {stacksOnly ? `Open a folder with z-stacks: ${RECOGNISED_FORMATS}` : "This folder has no sub-folders. You can still use it."}
      </EmptyState>
    );
  return (
    <FileList
      key={folder}
      dense
      singleClickFolders
      entries={entries}
      label={`Folders${stacksOnly ? " and stacks" : ""} in ${folder ? basename(folder) : ""}`}
      isSelected={(e) => ticked.includes(e.path)}
      onOpen={onOpen}
      onBack={files.data?.parent ? up : undefined}
      autoFocus={tookFocus}
      actions={(e) => (mode.kind === "stacks" && ticked.includes(e.path) ? <Check size={14} strokeWidth={2} className={s.tick} aria-label="Chosen" /> : null)}
    />
  );
}

/** The picker's buttons: what choosing means depends on the mode. */
function PickerFoot({ browse: { folder, ticked, setTicked, volumes }, mode, onCancel }: { browse: Browse; mode: Mode; onCancel: () => void }) {
  return (
    <div className={s.foot}>
      {mode.kind === "folder" && (
        <Button variant="primary" size="sm" disabled={!folder} onClick={() => folder && mode.onPick(folder)}>
          {mode.action ?? "Use"} {folder ? `“${basename(folder)}”` : "this folder"}
        </Button>
      )}
      {mode.kind === "stacks" && (
        <>
          <Button variant="primary" size="sm" disabled={!ticked.length} onClick={() => mode.onPick(ticked)}>
            {ticked.length ? `Add ${ticked.length} ${ticked.length === 1 ? "stack" : "stacks"}` : "Choose stacks"}
          </Button>
          {volumes.length > 1 && (
            <Button variant="ghost" size="sm" onClick={() => setTicked(ticked.length === volumes.length ? [] : volumes)}>
              {ticked.length === volumes.length ? "Clear" : `Choose all ${volumes.length}`}
            </Button>
          )}
        </>
      )}
      {mode.kind === "stack" && <span className={s.hint}>Click a stack to choose it.</span>}
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
