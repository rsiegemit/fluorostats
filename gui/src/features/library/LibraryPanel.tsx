import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useNavigate, type NavigateFunction } from "react-router-dom";
import { Calculator, ChartColumn, CornerLeftUp, FlaskConical, HardDrive, Search, X } from "lucide-react";
import { useFormats } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { EmptyState, IconButton, Notice, Select, Skeleton } from "@/components";
import { useApp } from "@/app/store";
import { basename } from "@/lib/format";
import { TableDialog } from "@/features/commands/TableActions";
import { FileList } from "./FileList";
import { formatsText, isStack, readerHint } from "./libraryModel";
import { type LibraryFolder, useLibraryFolder } from "./useLibraryFolder";
import s from "./LibraryPanel.module.css";

/** A results table (CSV): statistics, sample-size planning and figures run on it. */
const isTable = (e: Entry) => e.kind !== "folder" && e.name.toLowerCase().endsWith(".csv");

/** The row buttons: a folder becomes an experiment, results and experiments open, a table offers its commands. */
function entryActions(e: Entry, navigate: NavigateFunction, open: (e: Entry) => void) {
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
  if (isTable(e))
    return <IconButton size="sm" label="Compare groups, plan sample size or make a figure" icon={<Calculator size={14} strokeWidth={1.75} />} onClick={(ev) => (ev.stopPropagation(), open(e))} />;
  return null;
}

/** The left dock of Explore and Experiment: browse the allowed folders, open stacks, drag them onto conditions.
    `headAction` sits at the end of the header (Experiment's collapse button). */
export function LibraryPanel({ headAction, startFolder }: { headAction?: ReactNode; startFolder?: string | null } = {}) {
  const library = useLibraryFolder(startFolder);
  const { go, filter, setFilter, missing, crumbs } = library;
  const { data: formats } = useFormats();
  const filterRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const stackPath = useApp((st) => st.stackPath);
  const openStack = useApp((st) => st.openStack);
  const [table, setTable] = useState<string | null>(null);

  const open = (e: Entry) => {
    if (e.kind === "folder") go(e.path);
    else if (isStack(e)) openStack(e.path);
    else if (e.kind === "run") navigate(`/results?path=${encodeURIComponent(e.path)}`);
    else if (e.kind === "manifest") navigate(`/experiment?manifest=${encodeURIComponent(e.path)}`);
    else if (isTable(e)) setTable(e.path);
  };

  return (
    <div className={s.panel}>
      <LibraryHead library={library} headAction={headAction} />
      {/* the header names the folder in view; the path to it, from the allowed folder, sits below */}
      {crumbs.length > 1 && <LibraryCrumbs crumbs={crumbs.slice(0, -1)} onGo={go} />}
      <FilterBox filter={filter} onFilter={setFilter} inputRef={filterRef} />
      <LibraryBody library={library} filterRef={filterRef} selectedPath={stackPath} onOpen={open} actions={(e) => entryActions(e, navigate, open)} />
      {table && <TableDialog path={table} onClose={() => setTable(null)} />}
      {missing && (
        <div className={s.pad}>
          <Notice tone="warn" title="Some files need a reader">
            {readerHint(missing, formats)}
          </Notice>
        </div>
      )}
    </div>
  );
}

/** The allowed folder (a picker when there are several), the up button and the host's action. */
function LibraryHead({ library: { rootList, root, folder, files, go, up }, headAction }: { library: LibraryFolder; headAction: ReactNode }) {
  return (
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
        // the folder in view names the sheet; its ancestors are the path below
        <h2 className={s.rootName}>
          {folder === root && <HardDrive size={14} strokeWidth={1.75} aria-hidden="true" />}
          <span className={s.headName}>{folder ? basename(folder) : root ? basename(root) : "Library"}</span>
        </h2>
      )}
      <IconButton size="sm" label="Up one folder (Backspace)" icon={<CornerLeftUp size={14} strokeWidth={1.75} />} disabled={!files.data?.parent} onClick={up} />
      {headAction}
    </div>
  );
}

function LibraryCrumbs({ crumbs, onGo }: { crumbs: LibraryFolder["crumbs"]; onGo: (path: string) => void }) {
  return (
    <nav className={s.crumbs} aria-label="Folder path">
      {crumbs.map((c, i) => (
        <span key={c.path} className={s.crumb}>
          {i > 0 && <span className={s.sep} aria-hidden="true">/</span>}
          <button type="button" className={s.crumbBtn} onClick={() => onGo(c.path)}>
            {c.name}
          </button>
        </span>
      ))}
    </nav>
  );
}

interface FilterBoxProps {
  filter: string;
  onFilter: (value: string) => void;
  inputRef: RefObject<HTMLInputElement>;
}

function FilterBox({ filter, onFilter, inputRef }: FilterBoxProps) {
  return (
    <label className={s.filter}>
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <input
        ref={inputRef}
        value={filter}
        placeholder="Filter this folder"
        aria-label="Filter this folder"
        onChange={(ev) => onFilter(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Escape") onFilter("");
          if (ev.key === "ArrowDown") {
            ev.preventDefault();
            (ev.currentTarget.closest(`.${s.panel}`)?.querySelector('[role="listbox"]') as HTMLElement | null)?.focus();
          }
        }}
      />
      {filter && <IconButton size="sm" label="Clear filter" icon={<X size={13} strokeWidth={1.75} />} onClick={() => onFilter("")} />}
    </label>
  );
}

interface LibraryBodyProps {
  library: LibraryFolder;
  filterRef: RefObject<HTMLInputElement>;
  /** The open stack, shown as selected. */
  selectedPath: string | null;
  onOpen: (e: Entry) => void;
  actions: (e: Entry) => ReactNode;
}

function LibraryBody({ library, filterRef, selectedPath, onOpen, actions }: LibraryBodyProps) {
  const { roots, folder, files, entries, filter, setFilter, keepFocus, up, bodyRef, allFiles, setAllFiles, otherFiles } = library;
  const { data: formats } = useFormats();
  return (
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
          <EmptyState title="No stacks in this folder">
            FluoroStats opens {formatsText(formats)}
          </EmptyState>
        )
      ) : (
        <FileList
          key={folder}
          entries={entries}
          label={`Files in ${folder ? basename(folder) : "folder"}`}
          isSelected={(e) => e.path === selectedPath}
          onOpen={onOpen}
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
      {otherFiles > 0 && (
        <button type="button" className={s.others} onClick={() => setAllFiles(!allFiles)}>
          {allFiles ? "Hide the other files" : `Show ${otherFiles === 1 ? "1 other file" : `${otherFiles} other files`}`}
        </button>
      )}
    </div>
  );
}
