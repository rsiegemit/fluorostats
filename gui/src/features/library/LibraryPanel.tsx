import { failureText } from "@/lib/missing";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import clsx from "clsx";
import { useNavigate, type NavigateFunction } from "react-router-dom";
import { Calculator, ChartColumn, CornerLeftUp, FlaskConical, HardDrive, Search, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { useFormats } from "@/api/hooks";
import type { Entry } from "@/api/types";
import { Button, EmptyState, IconButton, Notice, Select, Skeleton } from "@/components";
import { useApp } from "@/app/store";
import { basename, dirname } from "@/lib/format";
import { focusStageNext } from "@/lib/stageFocus";
import { tableHref } from "@/features/commands/OpenTable";
import { FileList, type RowAction } from "./FileList";
import { FOLDER_UNLISTED, foldCrumbs, formatsText, holdsTablesOnly, isTableName, readerHint } from "./libraryModel";
import { type LibraryFolder, useLibraryFolder } from "./useLibraryFolder";
import s from "./LibraryPanel.module.css";
import { APP_NAME } from "@/lib/appName";
import { OPEN_RESULTS } from "@/features/jobs/JobRow";
import { PLACEHOLDER } from "@/features/results/chartMargins";
import { host } from "@/lib/host";
import { TOOLS } from "@/lib/tools";
import { isStack } from "@/lib/stacks";

/** A results table (CSV): statistics, sample-size planning and figures run on it. */
const isTable = (e: Entry) => e.kind !== "folder" && isTableName(e.name);

/** The row's action: a folder becomes an experiment, results and experiments open, a table offers its commands. */
function entryAction(e: Entry, navigate: NavigateFunction, open: (e: Entry) => void): RowAction | null {
  const icon = (I: typeof FlaskConical) => <I {...ICON} aria-hidden="true" />;
  if (e.kind === "folder") return { label: "Use as experiment", icon: icon(FlaskConical), run: () => navigate(`/experiment?folder=${encodeURIComponent(e.path)}`) };
  if (e.kind === "run") return { label: OPEN_RESULTS, icon: icon(ChartColumn), run: () => open(e) };
  if (e.kind === "manifest") return { label: "Open experiment", icon: icon(FlaskConical), run: () => open(e) };
  if (isTable(e)) return { label: `${TOOLS.compare.name}, ${TOOLS.plan.name.toLowerCase()} or ${TOOLS.figure.name.toLowerCase()}`, icon: icon(Calculator), run: () => open(e) };
  return null;
}

/** The left dock of Explore and Experiment: browse the allowed folders, open stacks, drag them onto conditions.
    `headAction` sits at the end of the header (Experiment's collapse button). `focusFilter`: the filter field has the
    focus as it is drawn, so typing filters and the arrow keys reach the list (the drawer over the rail). */
export function LibraryPanel({ headAction, startFolder, focusFilter }: { headAction?: ReactNode; startFolder?: string | null; focusFilter?: boolean } = {}) {
  const library = useLibraryFolder(startFolder);
  const { go, filter, setFilter, missing, crumbs } = library;
  const { data: formats } = useFormats();
  const filterRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const stackPath = useApp((st) => st.stackPath);
  const openStack = useApp((st) => st.openStack);
  useEffect(() => {
    if (focusFilter) filterRef.current?.focus({ preventScroll: true });
  }, [focusFilter]);

  const open = (e: Entry) => {
    if (e.kind === "folder") go(e.path);
    else if (isStack(e)) {
      focusStageNext();
      openStack(e.path);
    }
    // a run folder, or its record (run_config.json) seen inside it: the run's results, never an experiment
    else if (e.kind === "run") navigate(`/results?path=${encodeURIComponent(/\.json$/i.test(e.path) ? dirname(e.path) : e.path)}`);
    else if (e.kind === "manifest") navigate(`/experiment?manifest=${encodeURIComponent(e.path)}`);
    // a table: on its own page in Results, as a run opens there
    else if (isTable(e)) navigate(tableHref(e.path));
  };

  return (
    <div className={s.panel}>
      <LibraryHead library={library} headAction={headAction} />
      {/* the header names the folder in view, the path to it from the allowed folder below; a header that is the
          allowed-folder picker names no folder, so the path ends at the one in view */}
      {crumbs.length > 1 && <LibraryCrumbs crumbs={library.rootList.length > 1 ? crumbs : crumbs.slice(0, -1)} here={library.rootList.length > 1} onGo={go} />}
      <FilterBox filter={filter} onFilter={setFilter} inputRef={filterRef} />
      <LibraryBody library={library} filterRef={filterRef} selectedPath={stackPath} onOpen={open} action={(e) => entryAction(e, navigate, open)} />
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
          {folder === root && <HardDrive {...ICON} aria-hidden="true" />}
          <span className={s.headName}>{folder ? basename(folder) : root ? basename(root) : "Library"}</span>
        </h2>
      )}
      <IconButton size="sm" label="Up one folder (Backspace)" icon={<CornerLeftUp {...ICON} />} disabled={!files.data?.parent} onClick={up} />
      {headAction}
    </div>
  );
}

/** The path to the folder in view; with `here`, it ends at that folder, named and not a button. A path of more than three
    folders folds the ones between its first and last two into one "…" (`foldCrumbs`), which shows them again when pressed. */
function LibraryCrumbs({ crumbs, here = false, onGo }: { crumbs: LibraryFolder["crumbs"]; here?: boolean; onGo: (path: string) => void }) {
  const last = crumbs[crumbs.length - 1]?.path;
  const [unfoldedAt, unfold] = useState<string>();
  const { head, hidden, tail } = unfoldedAt === last ? { head: crumbs, hidden: [], tail: [] } : foldCrumbs(crumbs);
  const items = [...head, ...(hidden.length ? ["fold" as const] : []), ...tail];
  const between = hidden.map((c) => c.name).join(" / ");
  return (
    <nav className={s.crumbs} aria-label="Folder path">
      {items.map((c, i) => (
        <span key={c === "fold" ? c : c.path} className={clsx(s.crumb, c === "fold" && s.fold)}>
          {i > 0 && <span className={s.sep} aria-hidden="true">/</span>}
          {c === "fold" ? (
            <button type="button" className={s.crumbBtn} title={between} aria-label={`Show the folders between: ${between}`} onClick={() => unfold(last)}>
              …
            </button>
          ) : here && i === items.length - 1 ? (
            // its whole name on hover, as the other crumbs have, when the panel cuts it
            <span className={s.here} aria-current="location" title={c.name}>
              {c.name}
            </span>
          ) : (
            <button type="button" className={s.crumbBtn} title={c.name} onClick={() => onGo(c.path)}>
              {c.name}
            </button>
          )}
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
      <Search {...ICON} aria-hidden="true" />
      <input
        ref={inputRef}
        value={filter}
        placeholder="Filter this folder"
        aria-label="Filter this folder"
        onChange={(ev) => onFilter(ev.target.value)}
        onKeyDown={(ev) => {
          // Escape clears a filter first; with none to clear it is the sheet's (it puts the library away)
          if (ev.key === "Escape" && filter) {
            ev.preventDefault();
            onFilter("");
          }
          if (ev.key === "ArrowDown") {
            ev.preventDefault();
            (ev.currentTarget.closest(`.${s.panel}`)?.querySelector('[role="listbox"]') as HTMLElement | null)?.focus();
          }
        }}
      />
      {filter && <IconButton size="sm" label="Clear filter" icon={<X {...ICON} />} onClick={() => onFilter("")} />}
    </label>
  );
}

interface LibraryBodyProps {
  library: LibraryFolder;
  filterRef: RefObject<HTMLInputElement>;
  /** The open stack, shown as selected. */
  selectedPath: string | null;
  onOpen: (e: Entry) => void;
  action: (e: Entry) => RowAction | null;
}

function LibraryBody({ library, filterRef, selectedPath, onOpen, action }: LibraryBodyProps) {
  const { roots, folder, files, entries, filter, setFilter, keepFocus, up, bodyRef, allFiles, setAllFiles, otherFiles } = library;
  const { data: formats } = useFormats();
  return (
    // tabIndex -1: Firefox makes a scrolling box a Tab stop, and this one scrolls only while the list holds the
    // keyboard (its keys hint shows), so Shift+Tab onto it leaves the box, and the dialog, with no stop to rest on
    <div className={s.body} ref={bodyRef} tabIndex={-1}>
      {roots.isError || files.isError ? (
        <div className={s.pad}>
          <Notice tone="error" title={FOLDER_UNLISTED}>
            <span title={folder ?? undefined}>{failureText((files.error ?? roots.error)!, files.error ? folder : null)}</span>. Choose another folder.
          </Notice>
        </div>
      ) : files.isPending ? (
        <div className={s.skeletons} role="status">
          <span className="visually-hidden">Loading folder</span>
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} width={`${88 - ((i * 23) % 40)}%`} height={PLACEHOLDER.line} />
          ))}
        </div>
      ) : entries.length === 0 ? (
        filter ? (
          <EmptyState title="Nothing matches" action={<Button size="sm" onClick={() => setFilter("")}>Clear the filter</Button>}>
            No file or folder here contains “{filter}”.
          </EmptyState>
        ) : (
          <EmptyState title="No stacks in this folder">
            {APP_NAME} opens {formatsText(formats)}
          </EmptyState>
        )
      ) : (
        <>
          {holdsTablesOnly(files.data.entries) && (
            <p className={s.tablesHint}>This folder holds tables: choose one to compare conditions, plan sample size or make a figure{host.desktop ? ", or use File › Open Table…" : ""}.</p>
          )}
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
            action={action}
            draggable
            autoFocus={keepFocus}
          />
        </>
      )}
      {otherFiles > 0 && (
        <button type="button" className={s.others} onClick={() => setAllFiles(!allFiles)}>
          {allFiles ? "Hide the other files" : `Show ${otherFiles === 1 ? "1 other file" : `${otherFiles} other files`}`}
        </button>
      )}
    </div>
  );
}
