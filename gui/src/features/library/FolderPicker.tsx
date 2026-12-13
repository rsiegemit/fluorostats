import { failureText, isMissing } from "@/lib/missing";
import { useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Check, CornerLeftUp, X } from "lucide-react";
import { ICON, ICON_STRONG } from "@/components/icon";
import type { Entry, EntryKind, FileFormat } from "@/api/types";
import { useDataFolder, useFiles, useFormats, useRoots } from "@/api/hooks";
import { Button, EmptyState, IconButton, InDialog, Notice, Skeleton } from "@/components";
import { basename, dirname } from "@/lib/format";
import { middleTruncate } from "@/lib/distinctNames";
import { within } from "@/lib/dataset";
import { host } from "@/lib/host";
import { NativePicker } from "@/lib/host/NativePicker";
import { FileList } from "./FileList";
import { breadcrumbs, FOLDER_UNLISTED, formatsText, isTableName, recallFolder, rememberFolder, rootOf, sortEntries } from "./libraryModel";
import s from "./FolderPicker.module.css";
import { READABLE_FOLDERS, RUNS_FOLDER } from "@/lib/copy";
import { APP_NAME } from "@/lib/appName";
import { RUN_RECORD } from "@/lib/analyses";
import { PLACEHOLDER } from "@/features/results/chartMargins";

export type PickerMode = Mode;

type Mode =
  /** A folder: always the one in view (a click on a sub-folder only highlights it; a double-click or Enter opens it). */
  /** `data`: the folder a run reads its data from, when choosing where it writes: never opened in, and said to be data. */
  | { kind: "folder"; onPick: (path: string) => void; action?: string; summary?: (folder: string) => ReactNode; data?: string | null }
  /** `noun`: what one is called (`sampleNoun`), "stack" when not given. */
  | { kind: "stacks"; onPick: (paths: string[]) => void; noun?: string }
  | { kind: "stack"; onPick: (path: string) => void }
  /** One image or stack, 2D images included (e.g. a label image). */
  | { kind: "file"; onPick: (path: string) => void }
  /** One table (a CSV). */
  | { kind: "table"; onPick: (path: string) => void }
  /** A run folder (one holding run_config.json); the GUI's work folder is browsable too. */
  | { kind: "run"; onPick: (path: string) => void };

interface FolderPickerProps {
  title: string;
  mode: Mode;
  /** Where to start; else the folder last browsed, else the first allowed folder. */
  start?: string | null;
  onCancel: () => void;
  /** Taller list for a page-level picker. */
  tall?: boolean;
  /** Shown under the title, above the browser (a typed-path form). */
  children?: ReactNode;
}

/** The entry kinds each mode lists. */
const LISTED: Record<Mode["kind"], EntryKind[]> = {
  folder: ["folder"],
  stacks: ["folder", "volume"],
  stack: ["folder", "volume"],
  file: ["folder", "volume", "image"],
  table: ["folder", "other"],
  run: ["folder", "run"],
};

/** Whether a listed entry belongs in a mode's list (a table picker lists CSV files only). */
const listed = (kind: Mode["kind"], e: Entry) => LISTED[kind].includes(e.kind) && (kind !== "table" || e.kind === "folder" || isTableName(e.name) || /\.txt$/i.test(e.name));

const asFolder = (path: string, name = basename(path)): Entry => ({ name, path, kind: "folder", size: null, modified: 0, format: null, reader_missing: null });


/** The folders a picker may browse: the readable roots, plus the work folder when picking runs. */
function useRootList(runs: boolean) {
  const roots = useRoots(true);
  const rootList = useMemo(() => {
    if (!roots.data) return [];
    return runs ? [...new Set([...roots.data.roots, roots.data.workdir])] : roots.data.roots;
  }, [roots.data, runs]);
  return { roots, rootList };
}

/** The folder being browsed, what is ticked in it, and the listing of its folders (and stacks or runs).
    Picking a run starts at the list of roots (folder null); going up from a root returns there
    whenever there is more than one folder to choose from. Choosing where a run is written (`writes`) starts at the
    folder last chosen, else at that list: never on a root, which is a dataset or a library of them. */
function useBrowse(start: string | null | undefined, kind: Mode["kind"], data: string | null = null, writes = false) {
  const runs = kind === "run";
  const { roots, rootList } = useRootList(runs);
  // undefined: not placed yet; null: the list of allowed folders
  const [folder, setFolder] = useState<string | null | undefined>(runs ? null : undefined);
  const [ticked, setTicked] = useState<string[]>([]);

  useEffect(() => {
    if (folder !== undefined || !rootList.length) return;
    // never inside the data the run reads: its first offer would be to write there
    const fits = (p: string | null | undefined): p is string => !!p && !!rootOf(p, rootList) && !(data && within(p, data)) && !(writes && rootList.includes(p));
    const wanted = (writes ? [start] : [start, recallFolder(), roots.data?.start, ...rootList]).find(fits);
    setFolder(wanted ?? null);
  }, [folder, rootList, start, roots.data?.start, data, writes]);

  const files = useFiles(folder ?? null);
  const root = folder ? rootOf(folder, rootList) ?? folder : null;
  const [tookFocus, setTookFocus] = useState(false);
  // the sub-folder the cursor is on: what "Use" means before it is opened (r14 walk-3 R13-13)
  const [pointed, setPointed] = useState<string | null>(null);
  const go = (p: string | null) => {
    setTookFocus(true);
    setFolder(p);
    setTicked([]);
    setPointed(null);
    if (p && !runs) rememberFolder(p);
  };
  // a place to start that is no longer there (a folder moved or renamed) opens at the nearest one above it that is,
  // never in a folder that cannot be listed (r14 walk-3 R13-13)
  const gone = !tookFocus && !!folder && files.isError && isMissing(files.error);
  useEffect(() => {
    if (gone && folder && dirname(folder) !== folder && rootOf(dirname(folder), rootList)) setFolder(dirname(folder));
  }, [gone, folder, rootList]);
  const parent = files.data?.parent ?? null;
  const toRoots = runs || rootList.length > 1;
  const canUp = toRoots ? !!folder : !!parent;
  const up = () => go(parent && rootOf(parent, rootList) ? parent : toRoots ? null : parent);

  const atRoots = folder === null;
  const workdir = runs ? roots.data?.workdir : undefined;
  const nameOf = (p: string) => (p === workdir ? RUNS_FOLDER : basename(p));
  const entries = useMemo(
    () => (atRoots ? rootList.map((p) => asFolder(p, p === workdir ? RUNS_FOLDER : basename(p))) : sortEntries((files.data?.entries ?? []).filter((e) => listed(kind, e)))),
    [atRoots, rootList, files.data, kind, workdir],
  );
  const volumes = entries.filter((e) => e.kind === "volume").map((e) => e.path);
  const crumbs = folder && root ? breadcrumbs(folder, root).map((c) => ({ ...c, name: nameOf(c.path) === RUNS_FOLDER ? RUNS_FOLDER : c.name })) : [];
  const pending = atRoots ? roots.isPending : files.isPending;

  // the folder browsed is itself a results folder (a root that is one, or one opened): it can be opened from inside
  const isRun = !atRoots && !!files.data?.entries.some((e) => e.name === RUN_RECORD);
  // what a folder chooser's Use takes: the sub-folder chosen in the list, else the folder open; none while it cannot be listed
  const target = kind === "folder" ? (pointed ?? (files.isError ? null : folder ?? null)) : (folder ?? null);
  return { folder, target, atRoots, pending, ticked, setTicked, files, tookFocus, go, canUp, up, entries, volumes, crumbs, isRun, nameOf, pointed, setPointed };
}

type Browse = ReturnType<typeof useBrowse>;

/** A chooser of a folder, stacks, a file or a run folder: the system's own in the desktop app, else an inline browser. */
export function FolderPicker(props: FolderPickerProps) {
  return host.desktop ? <NativePicker title={props.title} mode={props.mode} start={props.start} onCancel={props.onCancel} /> : <InAppPicker {...props} />;
}

/** An inline browser of the allowed folders for choosing a folder, stacks or a run folder. */
function InAppPicker({ title, mode, start, onCancel, tall, children }: FolderPickerProps) {
  const browse = useBrowse(start, mode.kind, mode.kind === "folder" ? mode.data : null, mode.kind === "folder" && mode.data !== undefined);
  // in a dialog it is part of the dialog: the dialog's close and the picker's Cancel, never a third, and no shadow
  const inDialog = useContext(InDialog);
  const { go, setTicked } = browse;
  // opened under a form (Save in → A folder…), it is brought into view, never left under the footer (r12 a11y L2)
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!inDialog) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [inDialog]);

  const open = (e: Entry) => {
    if (e.kind === "folder") return go(e.path);
    if (mode.kind === "stack" || mode.kind === "file" || mode.kind === "table" || mode.kind === "run") return mode.onPick(e.path);
    if (mode.kind === "stacks") setTicked((t) => (t.includes(e.path) ? t.filter((p) => p !== e.path) : [...t, e.path]));
  };

  return (
    <div
      ref={box}
      className={clsx(s.picker, inDialog && s.inDialog)}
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
        {!inDialog && <IconButton size="sm" label="Close" icon={<X {...ICON} />} onClick={onCancel} />}
      </div>
      {children}
      <PickerPath browse={browse} />
      <div className={clsx(s.list, tall && s.listTall)}>
        <PickerList browse={browse} mode={mode} onOpen={open} />
      </div>
      <PickerFoot browse={browse} mode={mode} onCancel={onCancel} />
    </div>
  );
}

/** The "up one folder" button and the breadcrumbs of the folder being browsed. */
function PickerPath({ browse: { atRoots, canUp, up, go, crumbs } }: { browse: Browse }) {
  return (
    <div className={s.path}>
      <IconButton size="sm" label="Up one folder" icon={<CornerLeftUp {...ICON} />} disabled={!canUp} onClick={up} />
      <span className={s.crumbs}>
        {atRoots && <span className={s.here}>{READABLE_FOLDERS}</span>}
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

const noStacks = { title: "No stacks here", body: (formats?: FileFormat[]) => `Open a folder with z-stacks: ${formatsText(formats)}` };
const EMPTY: Record<Mode["kind"], { title: string; body: (formats?: FileFormat[]) => string }> = {
  // said once: the title says there are none, the body only what follows (r13 walk-3 R13-15)
  folder: { title: "No sub-folders", body: () => "You can still choose this folder." },
  stacks: noStacks,
  stack: noStacks,
  file: noStacks,
  table: { title: "No tables here", body: () => "Open a folder holding a CSV file." },
  run: { title: "No results folders here", body: () => `A results folder is one a ${APP_NAME} run wrote, with its run record, or a folder of tables a script wrote.` },
};

const LIST_WHAT: Record<Mode["kind"], string> = { folder: "Folders", stacks: "Folders and stacks", stack: "Folders and stacks", file: "Folders and images", table: "Folders and tables", run: "Folders and results" };

const HELD: [EntryKind, string][] = [["volume", "stack"], ["image", "image"], ["other", "other file"], ["manifest", "saved experiment"]];

/** What files a folder of no sub-folders holds, in words ("3 images and 1 other file"), or null when none: a folder of
    images is never called empty (the server says whether it asks first, `useDataFolder`). */
function filesHeld(entries: Entry[]): string | null {
  const said = HELD.map(([kind, noun]) => [entries.filter((e) => e.kind === kind).length, noun] as const)
    .filter(([n]) => n > 0)
    .map(([n, noun]) => `${n} ${noun}${n === 1 ? "" : "s"}`);
  return said.length ? [said.slice(0, -1).join(", "), said[said.length - 1]].filter(Boolean).join(" and ") : null;
}

/** The folder's listing: loading, failed, empty or the keyboard-driven list. */
function PickerList({ browse, mode, onOpen }: { browse: Browse; mode: Mode; onOpen: (e: Entry) => void }) {
  const { folder, atRoots, pending, files, entries, ticked, tookFocus, canUp, up, nameOf } = browse;
  const { data: formats } = useFormats();
  if (!atRoots && files.isError)
    return (
      <div className={s.pad}>
        <Notice tone="error" title={FOLDER_UNLISTED}>
          <span title={folder ?? undefined}>{failureText(files.error, folder ?? null)}</span>.
        </Notice>
      </div>
    );
  if (pending)
    return (
      <div className={s.skeletons}>
        {[80, 64, 72, 58].map((w) => (
          <Skeleton key={w} width={`${w}%`} height={PLACEHOLDER.line} />
        ))}
      </div>
    );
  if (entries.length === 0 && mode.kind === "run" && browse.isRun) return <EmptyState title="This is a results folder">It holds the {RUN_RECORD} a run wrote: open it below.</EmptyState>;
  const held = mode.kind === "folder" ? filesHeld(files.data?.entries ?? []) : null;
  if (entries.length === 0 && held) return <EmptyState title="No sub-folders">{`It holds ${held}.`}</EmptyState>;
  if (entries.length === 0) return <EmptyState title={EMPTY[mode.kind].title}>{EMPTY[mode.kind].body(formats)}</EmptyState>;
  return (
    <FileList
      key={folder ?? ""}
      dense
      singleClickFolders={mode.kind !== "folder"}
      entries={entries}
      label={atRoots ? READABLE_FOLDERS : `${LIST_WHAT[mode.kind]} in ${folder ? nameOf(folder) : ""}`}
      isSelected={(e) => ticked.includes(e.path)}
      onOpen={onOpen}
      onBack={canUp ? up : undefined}
      autoFocus={tookFocus}
      mark={(e) => (mode.kind === "stacks" && ticked.includes(e.path) ? <Check {...ICON_STRONG} className={s.tick} aria-label="Chosen" /> : null)}
      // only a plain "Use" chooser (a moved folder's) takes the sub-folder chosen; Fill from and Save in act on the folder in view
      onPoint={(e) => browse.setPointed(mode.kind === "folder" && !mode.action && e.kind === "folder" ? e.path : null)}
    />
  );
}

/** Characters of a folder's name a picker's button holds before it is cut in its middle (never wrapped mid-word). */
const BUTTON_NAME = 28;
/** A folder's name for a button: whole when short, else cut in its middle at a word, its end kept. */
const shortName = (folder: string) => middleTruncate(basename(folder), BUTTON_NAME, 4);

/** The picker's buttons: what choosing means depends on the mode. */
function PickerFoot({ browse: { target: folder, ticked, setTicked, volumes, files, isRun }, mode, onCancel }: { browse: Browse; mode: Mode; onCancel: () => void }) {
  // tables written by a script, not by a FluoroStats run (no run record): said so, and they open as tables (r14 walk-1 M-l)
  // a folder inside the run's data, or any other the server calls data, stays choosable (the server asks first), but is never the suggested answer
  const inData = mode.kind === "folder" && !!folder && !!mode.data && within(folder, mode.data);
  const guarded = useDataFolder(mode.kind === "folder" && mode.data !== undefined ? folder ?? null : null).data;
  const holder = !inData && folder && guarded?.folder && guarded.holds ? { folder: guarded.folder, holds: guarded.holds } : null;
  const asks = inData || !!holder;
  const scriptTables = mode.kind === "run" && !!folder && !!files.data && !files.data.in_run && files.data.entries.some((e) => isTableName(e.name));
  // the data note describes the action button too, so the warning is heard where the choice is made (r13 a11y L7)
  const dataNote = useId();
  // the platform's order: hints and extras, then Cancel, then the action at the far right
  return (
    <div className={s.foot}>
      {mode.kind === "stack" && <span className={s.hint}>Open a stack to choose it.</span>}
      {mode.kind === "file" && <span className={s.hint}>Open an image or stack to choose it.</span>}
      {mode.kind === "table" && <span className={s.hint}>Open a table to choose it.</span>}
      {mode.kind === "run" && !isRun && !scriptTables && <span className={s.hint}>Open a results folder to choose it.</span>}
      {scriptTables && (
        <span className={s.hint} role="note">
          A script wrote these tables, not a {APP_NAME} run (no run record): they open as tables, without a board.
        </span>
      )}
      {mode.kind === "folder" && folder && mode.summary && <span className={s.hint}>{mode.summary(folder)}</span>}
      {inData && (
        <span id={dataNote} className={s.hint} role="note">
          “{basename(folder)}” holds the data this run reads: {APP_NAME} asks before writing into it.
        </span>
      )}
      {holder && folder && (
        <span id={dataNote} className={s.hint} role="note">
          {folder === holder.folder ? `“${basename(folder)}” holds ${holder.holds}` : `“${basename(folder)}” is inside “${basename(holder.folder)}”, which holds ${holder.holds}`}: {APP_NAME} asks before writing into it.
        </span>
      )}
      {mode.kind === "stacks" && volumes.length > 1 && (
        <Button variant="quiet" onClick={() => setTicked(ticked.length === volumes.length ? [] : volumes)}>
          {ticked.length === volumes.length ? "Clear" : `Choose all ${volumes.length}`}
        </Button>
      )}
      <Button variant="quiet" className={s.cancel} onClick={onCancel}>
        Cancel
      </Button>
      {mode.kind === "folder" && (
        <Button variant={asks ? "secondary" : "primary"} disabled={!folder} title={folder ?? undefined} aria-describedby={asks ? dataNote : undefined} onClick={() => folder && mode.onPick(folder)}>
          {mode.action ?? "Use"} {folder ? `“${shortName(folder)}”` : "this folder"}
        </Button>
      )}
      {mode.kind === "stacks" && (
        <Button variant="primary" disabled={!ticked.length} onClick={() => mode.onPick(ticked)}>
          {ticked.length ? `Add ${ticked.length} ${mode.noun ?? "stack"}${ticked.length === 1 ? "" : "s"}` : `Choose ${mode.noun ?? "stack"}s`}
        </Button>
      )}
      {scriptTables && folder && (
        <Button variant="primary" title={folder} onClick={() => mode.onPick(folder)}>
          Open its tables
        </Button>
      )}
      {mode.kind === "run" && isRun && folder && (
        <Button variant="primary" title={folder} onClick={() => mode.onPick(folder)}>
          Open “{shortName(folder)}”
        </Button>
      )}
    </div>
  );
}
