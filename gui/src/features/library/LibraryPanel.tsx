import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChartColumn, CornerLeftUp, FlaskConical, FolderOpen, HardDrive, Search, X } from "lucide-react";
import type { Entry } from "@/api/types";
import { useFiles, useRoots } from "@/api/hooks";
import { EmptyState, IconButton, Notice, Select, Skeleton } from "@/components";
import { useApp } from "@/app/store";
import { basename } from "@/lib/format";
import { FileList } from "./FileList";
import { breadcrumbs, filterEntries, isStack, readerHint, recallFolder, RECOGNISED_FORMATS, rememberFolder, rootOf, sortEntries } from "./libraryModel";
import s from "./LibraryPanel.module.css";

/** The left dock of Explore and Experiment: browse the allowed folders, open stacks, drag them onto conditions.
    `headAction` sits at the end of the header (Experiment's collapse button). */
export function LibraryPanel({ headAction, startFolder }: { headAction?: ReactNode; startFolder?: string | null } = {}) {
  const roots = useRoots();
  const rootList = useMemo(() => roots.data?.roots ?? [], [roots.data]);
  const [folder, setFolder] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Keep focus in the list when the folder changes from inside it (Enter, Backspace, double-click).
  const [keepFocus, setKeepFocus] = useState(false);
  const navigate = useNavigate();
  const stackPath = useApp((st) => st.stackPath);
  const openStack = useApp((st) => st.openStack);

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

  const open = (e: Entry) => {
    if (e.kind === "folder") go(e.path);
    else if (isStack(e)) openStack(e.path);
    else if (e.kind === "run") navigate(`/results?path=${encodeURIComponent(e.path)}`);
    else if (e.kind === "manifest") navigate(`/experiment?manifest=${encodeURIComponent(e.path)}`);
  };

  const actions = (e: Entry) => {
    if (e.kind === "folder")
      return (
        <IconButton
          size="sm"
          label="Use as experiment"
          icon={<FlaskConical size={14} strokeWidth={1.75} />}
          onClick={(ev) => {
            ev.stopPropagation();
            navigate(`/experiment?folder=${encodeURIComponent(e.path)}`);
          }}
        />
      );
    if (e.kind === "run")
      return <IconButton size="sm" label="Open results" icon={<ChartColumn size={14} strokeWidth={1.75} />} onClick={(ev) => (ev.stopPropagation(), open(e))} />;
    if (e.kind === "manifest")
      return <IconButton size="sm" label="Open experiment" icon={<FlaskConical size={14} strokeWidth={1.75} />} onClick={(ev) => (ev.stopPropagation(), open(e))} />;
    return null;
  };

  const crumbs = folder && root ? breadcrumbs(folder, root) : [];

  return (
    <div className={s.panel}>
      <div className={s.head}>
        {rootList.length > 1 ? (
          <Select aria-label="Allowed folder" className={s.root} value={root ?? ""} onChange={(ev) => go(ev.target.value)}>
            {rootList.map((r) => (
              <option key={r} value={r}>
                {basename(r)}
              </option>
            ))}
          </Select>
        ) : (
          <span className={s.rootName}>
            <HardDrive size={14} strokeWidth={1.75} aria-hidden="true" />
            {root ? basename(root) : "Library"}
          </span>
        )}
        <IconButton size="sm" label="Up one folder (Backspace)" icon={<CornerLeftUp size={14} strokeWidth={1.75} />} disabled={!files.data?.parent} onClick={up} />
        {headAction}
      </div>

      {crumbs.length > 1 && (
        <nav className={s.crumbs} aria-label="Folder path">
          {crumbs.map((c, i) => (
            <span key={c.path} className={s.crumb}>
              {i > 0 && <span className={s.sep} aria-hidden="true">/</span>}
              {i === crumbs.length - 1 ? (
                <span aria-current="page" className={s.here}>
                  {c.name}
                </span>
              ) : (
                <button type="button" className={s.crumbBtn} onClick={() => go(c.path)}>
                  {c.name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}

      <label className={s.filter}>
        <Search size={14} strokeWidth={1.75} aria-hidden="true" />
        <input
          ref={filterRef}
          value={filter}
          placeholder="Filter this folder"
          aria-label="Filter this folder"
          onChange={(ev) => setFilter(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Escape") setFilter("");
            if (ev.key === "ArrowDown") {
              ev.preventDefault();
              (ev.currentTarget.closest(`.${s.panel}`)?.querySelector('[role="listbox"]') as HTMLElement | null)?.focus();
            }
          }}
        />
        {filter && <IconButton size="sm" label="Clear filter" icon={<X size={13} strokeWidth={1.75} />} onClick={() => setFilter("")} />}
      </label>

      <div className={s.body} ref={bodyRef}>
        {roots.isError || files.isError ? (
          <div className={s.pad}>
            <Notice tone="error" title="This folder could not be listed">
              {(files.error ?? roots.error)?.message}. Choose another folder, or check that it still exists.
            </Notice>
          </div>
        ) : files.isPending ? (
          <div className={s.skeletons} aria-label="Loading folder">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} width={`${88 - ((i * 23) % 40)}%`} height={14} />
            ))}
          </div>
        ) : entries.length === 0 ? (
          filter ? (
            <EmptyState title="Nothing matches" action={<button type="button" className={s.link} onClick={() => setFilter("")}>Clear the filter</button>}>
              No file or folder here contains “{filter}”.
            </EmptyState>
          ) : (
            <EmptyState icon={<FolderOpen size={20} strokeWidth={1.5} />} title="No stacks in this folder">
              FluoroStats opens {RECOGNISED_FORMATS}
            </EmptyState>
          )
        ) : (
          <FileList
            key={folder}
            entries={entries}
            label={`Files in ${folder ? basename(folder) : "folder"}`}
            isSelected={(e) => e.path === stackPath}
            onOpen={open}
            onBack={files.data?.parent ? up : undefined}
            onType={(ch) => {
              setFilter((f) => f + ch);
              filterRef.current?.focus();
            }}
            actions={actions}
            draggable
            autoFocus={keepFocus}
          />
        )}
      </div>

      {missing && (
        <div className={s.pad}>
          <Notice tone="warn" title="Some files need a reader">
            {readerHint(missing)}
          </Notice>
        </div>
      )}
    </div>
  );
}
