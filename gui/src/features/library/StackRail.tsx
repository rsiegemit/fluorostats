import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid } from "lucide-react";
import { api } from "@/api/client";
import { useFiles, useRoots } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { Tooltip } from "@/components";
import { useApp } from "@/app/store";
import { basename, dirname, fileStem } from "@/lib/format";
import { requestThumb, useThumbPending, useThumbs } from "@/lib/thumbs";
import { isBlankName, rootOf } from "./libraryModel";
import { folderStacks, shortNames, siblingFolders, stepStack } from "./stackModel";
import s from "./StackRail.module.css";

const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable='true']");

/** J and K open the previous and next stack of the rail. */
function useStepKeys(paths: string[], current: string | null, open: (p: string) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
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
    const ask = () => requestThumb(entry.path, api.mipUrl(entry.path, 0, "z"));
    if (typeof IntersectionObserver === "undefined" || !tile.current) return ask();
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (ask(), io.disconnect()));
    io.observe(tile.current);
    return () => io.disconnect();
  }, [entry, has]);
  return tile;
}

function StackTile({ entry, label, current, thumb, onOpen }: { entry: Entry; label: string; current: boolean; thumb?: string; onOpen: () => void }) {
  const tile = useThumbWhenSeen(entry, !!thumb);
  const loading = useThumbPending(entry.path);
  return (
    <li>
      <button ref={tile} type="button" className={clsx(s.tile, current && s.current)} aria-current={current || undefined} title={entry.name} onClick={onOpen}>
        <span className={clsx(s.thumb, loading && s.loading)}>{thumb && <img src={thumb} alt="" draggable={false} />}</span>
        <span className={s.label}>{label}</span>
      </button>
    </li>
  );
}

/** Explore's left edge: "All stacks" (the library), the open stack's folder as a column of stacks, and the folders beside it. */
export function StackRail({ onLibrary }: { onLibrary: () => void }) {
  const stackPath = useApp((st) => st.stackPath)!;
  const openStack = useApp((st) => st.openStack);
  const { folder, stacks, siblings, choose } = useRailFolder(stackPath);
  const thumbs = useThumbs();
  const paths = useMemo(() => stacks.map((e) => e.path), [stacks]);
  useStepKeys(paths, stackPath, openStack);

  const samples = stacks.filter((e) => !isBlankName(e.path));
  const short = shortNames(samples.map((e) => fileStem(e.name)));
  const labelOf = (e: Entry) => (isBlankName(e.path) ? fileStem(e.name) : (short[samples.indexOf(e)] ?? e.name));

  return (
    <nav className={s.rail} aria-label="Stacks">
      <Tooltip content="Open a folder" shortcut="openFolder" placement="right" className={s.allTip}>
        <button type="button" className={s.all} onClick={onLibrary}>
          <LayoutGrid size={18} strokeWidth={1.5} aria-hidden="true" />
          <span>All stacks</span>
        </button>
      </Tooltip>
      <div className={s.scroll}>
        <p className={s.folder} title={folder}>
          {basename(folder)}
        </p>
        <ul className={s.stacks} aria-label={`Stacks in ${basename(folder)}`}>
          {stacks.map((e) => (
            <StackTile key={e.path} entry={e} label={labelOf(e)} current={e.path === stackPath} thumb={thumbs[e.path]} onOpen={() => openStack(e.path)} />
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
