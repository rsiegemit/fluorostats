import { useEffect, useMemo, useRef, useState } from "react";
import { useFiles, useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { breadcrumbs, filterEntries, isWorkFile, recallFolder, rememberFolder, showsTables, sortEntries } from "./libraryModel";
import { rootOf } from "@/lib/format";
import { countsAsStack } from "@/lib/stacks";

/** The folder the library shows: where it starts, how it moves, and its filtered listing. */
export function useLibraryFolder(startFolder: string | null | undefined) {
  const roots = useRoots();
  const rootList = useMemo(() => roots.data?.roots ?? [], [roots.data]);
  const [folder, setFolder] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  // Keep focus in the list when the folder changes from inside it (Enter, Backspace, double-click).
  const [keepFocus, setKeepFocus] = useState(false);

  // A host (e.g. an experiment) can point the library at its own folder.
  useEffect(() => {
    if (startFolder && rootList.length && rootOf(startFolder, rootList)) setFolder(startFolder);
  }, [startFolder, rootList]);

  // Start at the host's folder, else where this session left off, else where the engine says
  // browsing starts (Documents, not the whole home folder).
  const fallback = roots.data?.start ?? rootList[0];
  useEffect(() => {
    if (folder || !rootList.length) return;
    const wanted = [startFolder, recallFolder()].find((p): p is string => !!p && !!rootOf(p, rootList));
    setFolder(wanted ?? fallback!);
  }, [folder, rootList, startFolder, fallback]);

  const files = useFiles(folder);
  const root = folder ? rootOf(folder, rootList) ?? rootList[0] ?? folder : null;

  // The folder being browsed is the project context the top bar shows (not a bare root), and so is a root the user
  // granted in the desktop app: that is a dataset itself, never a library of them (r12 walk-2 M4); and so is a root
  // chosen in the library that holds stacks itself, a flat dataset (r13 walk-2 M3)
  const setFolderPath = useApp((st) => st.setFolderPath);
  const granted = roots.data?.granted;
  const flat = folder === root && (files.data?.entries ?? []).some(countsAsStack);
  useEffect(() => {
    if (folder) setFolderPath(folder === root && !(granted ?? []).includes(folder) && !flat ? null : folder);
  }, [folder, root, granted, flat, setFolderPath]);

  const go = (path: string) => {
    setKeepFocus(!!bodyRef.current?.contains(document.activeElement));
    setFolder(path);
    setFilter("");
    rememberFolder(path);
  };
  const up = () => {
    if (files.data?.parent) go(files.data.parent);
  };

  const [allFiles, setAllFiles] = useState(false);
  const listed = files.data?.entries ?? [];
  const inRun = showsTables(listed, !!files.data?.in_run);
  // those the filter typed would show, never every one in the folder (r13 desktop L11)
  const otherFiles = filterEntries(listed.filter((e) => !isWorkFile(e, inRun)), filter).length;
  const entries = useMemo(
    () => filterEntries(sortEntries((files.data?.entries ?? []).filter((e) => allFiles || isWorkFile(e, inRun))), filter),
    [files.data, filter, allFiles, inRun],
  );
  const missing = files.data?.entries.find((e) => e.reader_missing);
  const crumbs = folder && root ? breadcrumbs(folder, root) : [];

  return { roots, rootList, root, folder, files, filter, setFilter, bodyRef, keepFocus, go, up, entries, missing, crumbs, allFiles, setAllFiles, otherFiles };
}

export type LibraryFolder = ReturnType<typeof useLibraryFolder>;
