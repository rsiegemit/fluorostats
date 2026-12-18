import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyEvent, type MouseEvent } from "react";
import { FileX, LayoutGrid } from "lucide-react";
import { ICON, ICON_XL } from "@/components/icon";
import { api } from "@/api/client";
import { useFiles, useRoots } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { Tooltip } from "@/components";
import { elidedPath } from "@/components/PathValue";
import { tileAfter } from "@/lib/tileNav";
import { inSingleKeyScope } from "@/lib/shortcuts";
import { toggleCompared, useApp } from "@/app/store";
import { basename, dirname, fileStem, rootOf } from "@/lib/format";
import { THUMB_SIZE, requestThumb, useThumbFailed, useThumbPending, useThumbs } from "@/lib/thumbs";
import { shortNames, siblingFolders, stepStack } from "./stackModel";
import { distinctNames } from "@/lib/distinctNames";
import s from "./StackRail.module.css";
import { looksLikeBlank } from "@/lib/names";
import { folderStacks } from "@/lib/stacks";

/** The characters a tile's name shows on its two lines in the rail's width (small text): a longer one is cut in its middle. */
const RAIL_LABEL_CHARS = 20;

/** Stack names as the rail shows them: without the start they all share when that leaves words, then each within the tile's two lines and apart from the others. */
const railNames = (list: readonly Entry[]) => distinctNames(shortNames(list.map((e) => fileStem(e.name))), RAIL_LABEL_CHARS);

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

/**
 * The rail is one Tab stop (roving): the tile last focused, else the open stack's, else the first, takes Tab, and ↑ ↓ Home and
 * End move among the tiles, so passing a folder of fifty stacks costs one stop, not fifty. The open stack's tile takes it back
 * when another stack opens.
 */
function useRailStop(paths: readonly string[], current: string) {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => setLast(null), [current]);
  const stop = paths.find((p) => p === last) ?? (paths.includes(current) ? current : paths[0]);
  const onKeyDown = (ev: ReactKeyEvent<HTMLElement>) => {
    const here = ev.target instanceof HTMLElement && ev.target.matches("[data-rail-tile]") ? ev.target : null;
    if (!here || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !["ArrowUp", "ArrowDown", "Home", "End"].includes(ev.key)) return;
    ev.preventDefault();
    const all = [...ev.currentTarget.querySelectorAll<HTMLElement>("[data-rail-tile]")];
    const boxes = all.map((el) => ({ left: 0, top: Math.round(el.getBoundingClientRect().top + ev.currentTarget.scrollTop) }));
    all[tileAfter(boxes, all.indexOf(here), ev.key)]?.focus();
  };
  return { stop, onFocus: setLast, onKeyDown };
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
  /** The name as the tile shows it: cut to the rail's two lines, apart from its neighbours'. */
  shown: string;
  current: boolean;
  /** Shown side by side with the open stack. */
  compared: boolean;
  thumb?: string;
  onOpen: (ev: MouseEvent) => void;
  /** The tile Tab takes (the rail is one Tab stop: its tiles are reached by ↑ and ↓). */
  tabStop: boolean;
  onFocus: () => void;
}

function StackTile({ entry, label, shown, current, compared, thumb, onOpen, tabStop, onFocus }: TileProps) {
  const tile = useThumbWhenSeen(entry, !!thumb);
  const pending = useThumbPending(entry.path);
  // a stack the server could not read: marked as Experiment marks it, never an empty square
  const unreadable = useThumbFailed(entry.path) && !thumb;
  // until its picture comes (asked for, or waiting to be seen or for the open stack's first plane): the skeleton
  const loading = !thumb && !unreadable && (pending || !entry.reader_missing);
  return (
    <li>
      <button
        ref={tile}
        type="button"
        className={clsx(s.tile, current && s.current, compared && s.compared)}
        aria-current={current || undefined}
        data-compared={compared || undefined}
        title={entry.name}
        aria-label={label || entry.name}
        data-rail-tile=""
        tabIndex={tabStop ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
      >
        <span className={clsx(s.thumb, loading && s.loading, unreadable && s.unreadable)} data-loading={loading || undefined}>
          {thumb && <img src={thumb} alt="" draggable={false} />}
          {unreadable && (
            <>
              <FileX {...ICON} aria-hidden="true" />
              <span className={s.unreadableWord}>Unreadable</span>
            </>
          )}
        </span>
        {/* on two lines, cut in its middle when longer, so stacks named alike to their ends still read apart; the button says it whole */}
        <span className={s.label}>{breakable(shown)}</span>
      </button>
    </li>
  );
}

/** Explore's left edge: "Library", the open stack's folder as a column of stacks, and the folders beside it. */
/** A folder name that may break after "_", "-" and "." as well as at spaces ("_immuno_ 14D"), so a long name wraps
    at its own parts, never mid-word ("immunostai / ning"). */
export const breakable = (name: string) => name.replace(/([_.-])(?=\S)/g, "$1\u200b");

export function StackRail({ onLibrary }: { onLibrary: () => void }) {
  const stackPath = useApp((st) => st.stackPath)!;
  const openStack = useApp((st) => st.openStack);
  const compare = useApp((st) => st.compare);
  const setCompare = useApp((st) => st.setCompare);
  // ⌘-click (Ctrl elsewhere) adds a stack to the comparison, or takes it out
  const open = (path: string) => (ev: MouseEvent) => (ev.metaKey || ev.ctrlKey ? setCompare(toggleCompared(compare, stackPath, path)) : openStack(path));
  const { folder, stacks, siblings, choose } = useRailFolder(stackPath);
  const thumbs = useThumbs();
  // the samples, then the blanks under their own heading: J and K step in that order too
  const samples = useMemo(() => stacks.filter((e) => !looksLikeBlank(e.path)), [stacks]);
  const blanks = useMemo(() => stacks.filter((e) => looksLikeBlank(e.path)), [stacks]);
  const paths = useMemo(() => [...samples, ...blanks].map((e) => e.path), [samples, blanks]);
  useStepKeys(paths, stackPath, openStack);
  const roving = useRailStop(paths, stackPath);

  const tiles = (list: Entry[], short: string[]) =>
    list.map((e, i) => (
      <StackTile
        key={e.path}
        entry={e}
        label={fileStem(e.name)}
        shown={short[i] ?? e.name}
        current={e.path === stackPath}
        compared={compare.length > 1 && compare.includes(e.path)}
        thumb={thumbs[e.path]}
        onOpen={open(e.path)}
        tabStop={e.path === roving.stop}
        onFocus={() => roving.onFocus(e.path)}
      />
    ));

  return (
    <nav className={s.rail} aria-label="Stacks">
      <Tooltip content="Open a folder" shortcut="openFolder" placement="right" className={s.allTip}>
        <button type="button" className={s.all} onClick={onLibrary}>
          <LayoutGrid {...ICON_XL} aria-hidden="true" />
          <span>Library</span>
        </button>
      </Tooltip>
      <div className={s.scroll} onKeyDown={roving.onKeyDown}>
        <p className={s.folder} title={elidedPath(folder, true)}>
          {breakable(basename(folder))}
        </p>
        <ul className={s.stacks} aria-label={`Stacks in ${basename(folder)}`}>
          {tiles(samples, railNames(samples))}
        </ul>
        {blanks.length > 0 && (
          <>
            <p className={s.subhead} aria-hidden="true">
              Blanks
            </p>
            <ul className={s.stacks} aria-label={`Blanks in ${basename(folder)}`}>
              {tiles(blanks, railNames(blanks))}
            </ul>
          </>
        )}
        <OtherFolders folders={siblings} onChoose={choose} />
      </div>
    </nav>
  );
}

/** The folders beside the one shown, behind one counted line: a parent folder may hold dozens of unrelated ones. */
function OtherFolders({ folders, onChoose }: { folders: Entry[]; onChoose: (path: string) => void }) {
  if (folders.length === 0) return null;
  return (
    <details className={s.othersBox}>
      <summary className={s.othersHead}>Other folders ({folders.length})</summary>
      <ul className={s.others} aria-label="Folders beside it">
        {folders.map((f) => (
          <li key={f.path}>
            <button type="button" className={s.other} title={f.path} onClick={() => onChoose(f.path)}>
              {f.name}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
