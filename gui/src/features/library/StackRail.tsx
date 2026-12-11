import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { FileX, LayoutGrid } from "lucide-react";
import { ICON, ICON_XL } from "@/components/icon";
import { api } from "@/api/client";
import { useFiles, useRoots } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { Tooltip } from "@/components";
import { inSingleKeyScope } from "@/lib/shortcuts";
import { toggleCompared, useApp } from "@/app/store";
import { basename, dirname, fileStem } from "@/lib/format";
import { THUMB_SIZE, requestThumb, useThumbFailed, useThumbPending, useThumbs } from "@/lib/thumbs";
import { looksLikeBlank, rootOf } from "./libraryModel";
import { folderStacks, shortNames, siblingFolders, stepStack } from "./stackModel";
import { ellipsis } from "@/features/results/board/labelLayout";
import s from "./StackRail.module.css";

/** The characters a tile's name shows in the rail's width (its small text): a longer one is cut in its middle. */
const RAIL_LABEL_CHARS = 10;

const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable='true']");

/** J and K open the previous and next stack of the rail, with focus in the rail or the viewer. */
function useStepKeys(paths: string[], current: string | null, open: (p: string) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target) || !inSingleKeyScope(e.target)) return;
      const step = { j: -1, k: 1 }[e.key.toLowerCase()];
      const next = step ? stepStack(paths, current, step) : null;
      if (!next) return;
      e.preventDefault();
      open(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paths, current, open]);
}

/** The folder the rail shows (the open stack's, until another condition is chosen), its stacks and the folders beside it. */
function useRailFolder(stackPath: string) {
  const [chosen, setChosen] = useState<string | null>(null);
  const home = dirname(stackPath);
  useEffect(() => setChosen(null), [home]);
  const folder = chosen ?? home;
  const roots = useRoots();
  const parent = dirname(folder);
  // the folder above can be listed only inside an allowed folder
  const listable = parent !== folder && !!roots.data && !!rootOf(parent, roots.data.roots);
  const files = useFiles(folder);
  const around = useFiles(listable ? parent : null);
  const stacks = useMemo(() => folderStacks(files.data?.entries ?? []), [files.data]);
  const siblings = useMemo(() => siblingFolders(around.data?.entries ?? [], folder), [around.data, folder]);
  return { folder, stacks, siblings, choose: setChosen };
}

/** Asks for the stack's picture once its tile scrolls into view (at once where that cannot be watched). */
function useThumbWhenSeen(entry: Entry, has: boolean) {
  const tile = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (has || entry.reader_missing) return;
    const ask = () => requestThumb(entry.path, api.pictureUrl(entry.path, 2 * THUMB_SIZE));
    if (typeof IntersectionObserver === "undefined" || !tile.current) return ask();
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (ask(), io.disconnect()));
    io.observe(tile.current);
    return () => io.disconnect();
  }, [entry, has]);
  return tile;
}

interface TileProps {
  entry: Entry;
  label: string;
  current: boolean;
  /** Shown side by side with the open stack. */
  compared: boolean;
  thumb?: string;
  onOpen: (ev: MouseEvent) => void;
}

function StackTile({ entry, label, current, compared, thumb, onOpen }: TileProps) {
  const tile = useThumbWhenSeen(entry, !!thumb);
  const loading = useThumbPending(entry.path);
  // a stack the server could not read: marked as Experiment marks it, never an empty square
  const unreadable = useThumbFailed(entry.path) && !thumb;
  return (
    <li>
      <button
        ref={tile}
        type="button"
        className={clsx(s.tile, current && s.current, compared && s.compared)}
        aria-current={current || undefined}
        data-compared={compared || undefined}
        title={entry.name}
        aria-label={label}
        onClick={onOpen}
      >
        <span className={clsx(s.thumb, loading && s.loading, unreadable && s.unreadable)}>
          {thumb && <img src={thumb} alt="" draggable={false} />}
          {unreadable && (
            <>
              <FileX {...ICON} aria-hidden="true" />
              <span className={s.unreadableWord}>Unreadable</span>
            </>
          )}
        </span>
        {/* cut in its middle, so stacks named alike to their ends still read apart; the button says it whole */}
        <span className={s.label}>{ellipsis(label, RAIL_LABEL_CHARS)}</span>
      </button>
    </li>
  );
}

/** Explore's left edge: "Library", the open stack's folder as a column of stacks, and the folders beside it. */
export function StackRail({ onLibrary }: { onLibrary: () => void }) {
  const stackPath = useApp((st) => st.stackPath)!;
  const openStack = useApp((st) => st.openStack);
  const compare = useApp((st) => st.compare);
  const setCompare = useApp((st) => st.setCompare);
  // ⌘-click (Ctrl elsewhere) adds a stack to the comparison, or takes it out
  const open = (path: string) => (ev: MouseEvent) => (ev.metaKey || ev.ctrlKey ? setCompare(toggleCompared(compare, stackPath, path)) : openStack(path));
  const { folder, stacks, siblings, choose } = useRailFolder(stackPath);
  const thumbs = useThumbs();
  const paths = useMemo(() => stacks.map((e) => e.path), [stacks]);
  useStepKeys(paths, stackPath, openStack);

  const samples = stacks.filter((e) => !looksLikeBlank(e.path));
  const short = shortNames(samples.map((e) => fileStem(e.name)));
  const labelOf = (e: Entry) => (looksLikeBlank(e.path) ? fileStem(e.name) : (short[samples.indexOf(e)] ?? e.name));

  return (
    <nav className={s.rail} aria-label="Stacks">
      <Tooltip content="Open a folder" shortcut="openFolder" placement="right" className={s.allTip}>
        <button type="button" className={s.all} onClick={onLibrary}>
          <LayoutGrid {...ICON_XL} aria-hidden="true" />
          <span>Library</span>
        </button>
      </Tooltip>
      <div className={s.scroll}>
        <p className={s.folder} title={folder}>
          {basename(folder)}
        </p>
        <ul className={s.stacks} aria-label={`Stacks in ${basename(folder)}`}>
          {stacks.map((e) => (
            <StackTile key={e.path} entry={e} label={labelOf(e)} current={e.path === stackPath} compared={compare.length > 1 && compare.includes(e.path)} thumb={thumbs[e.path]} onOpen={open(e.path)} />
          ))}
        </ul>
        {siblings.length > 0 && (
          <ul className={s.others} aria-label="Folders beside it">
            {siblings.map((f) => (
              <li key={f.path}>
                <button type="button" className={s.other} title={f.path} onClick={() => choose(f.path)}>
                  {f.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
}
