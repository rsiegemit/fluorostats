import { useEffect, useMemo, useRef, useState } from "react";
import { useFiles, useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { breadcrumbs, filterEntries, recallFolder, rememberFolder, rootOf, sortEntries } from "./libraryModel";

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

  // Start where this session left off, else at the first root.
  useEffect(() => {
    if (folder || !rootList.length) return;
    const last = recallFolder();
    setFolder(last && rootOf(last, rootList) ? last : rootList[0]!);
  }, [folder, rootList]);

  const files = useFiles(folder);
  const root = folder ? rootOf(folder, rootList) ?? rootList[0] ?? folder : null;

  // The folder being browsed is the project context the top bar shows (not a bare root).
  const setFolderPath = useApp((st) => st.setFolderPath);
  useEffect(() => {
    if (folder) setFolderPath(folder === root ? null : folder);
  }, [folder, root, setFolderPath]);

  const go = (path: string) => {
    setKeepFocus(!!bodyRef.current?.contains(document.activeElement));
    setFolder(path);
    setFilter("");
    rememberFolder(path);
  };
  const up = () => {
    if (files.data?.parent) go(files.data.parent);
  };

  const entries = useMemo(() => filterEntries(sortEntries(files.data?.entries ?? []), filter), [files.data, filter]);
  const missing = files.data?.entries.find((e) => e.reader_missing)?.reader_missing;
  const crumbs = folder && root ? breadcrumbs(folder, root) : [];

  return { roots, rootList, root, folder, files, filter, setFilter, bodyRef, keepFocus, go, up, entries, missing, crumbs };
}

export type LibraryFolder = ReturnType<typeof useLibraryFolder>;
