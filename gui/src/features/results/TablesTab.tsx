import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Columns3, Download } from "lucide-react";
import { ICON, ICON_SM_STRONG } from "@/components/icon";
import { api } from "@/api/client";
import { SaveLink } from "@/lib/host/SaveLink";
import { SAVE_VERB } from "@/lib/download";
import { useTable } from "@/api/hooks";
import type { AnalysisId, RunFile, Scalar, Table } from "@/api/types";
import { Button, EmptyState, Notice, Skeleton, usePopoverDismissal, usePopoverPosition } from "@/components";
import { commandTarget, nextSort, orientTable, sortRows, typeColumns, type Column, type Sort } from "./tableModel";
import { cellText, columnLabel, emptyColumns, fileLabel } from "./columnNames";
import { TableChart } from "./TableChart";
import { AnalyseMenu } from "./AnalyseMenu";
import type { ParentRun } from "@/features/commands/CommandDialog";
import { fileNamed } from "./summaryModel";
import { useSummarySpec } from "./hooks";
import s from "./TablesTab.module.css";

const PAGE = 300;

/** Every CSV of the run: pick one, sort, choose columns, chart it, download. */
/** `run`: the run these tables are of, for the side runs the Analyse menu starts. */
export function TablesTab({ files, tool = null, run }: { files: RunFile[]; tool?: AnalysisId | null; run?: ParentRun }) {
  const [chosen, setChosen] = useState<string | null>(files[0]?.path ?? null);
  const file = files.find((f) => f.path === chosen) ?? files[0] ?? null;
  // A table of test results (contrasts.csv) cannot be compared again: the commands then run on the per-sample table.
  const spec = useSummarySpec(tool);
  const perSample = spec ? (fileNamed(files, spec.perSample)?.path ?? null) : null;
  if (!file) return <EmptyState title="No tables">This run wrote no CSV files.</EmptyState>;
  return (
    <div className={s.layout}>
      <nav className={s.files} aria-label="Tables">
        {files.map((f) => (
          <button
            key={f.path}
            type="button"
            className={clsx(s.file, f.path === file.path && s.fileOn)}
            aria-current={f.path === file.path ? "true" : undefined}
            onClick={() => setChosen(f.path)}
            title={f.name}
          >
            <span className={s.fileName}>{fileLabel(f.name)}</span>
          </button>
        ))}
      </nav>
      <DataTable key={file.path} file={file} tool={tool} perSample={perSample} run={run} />
    </div>
  );
}

function DataTable({ file, tool, perSample, run }: { file: RunFile; tool: AnalysisId | null; perSample: string | null; run?: ParentRun }) {
  const table = useTable(file.path);
  const [sort, setSort] = useState<Sort | null>(null);
  // until the user chooses, columns with no value at all start hidden
  const [chosenHidden, setHidden] = useState<Set<number> | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [charting, setCharting] = useState(false);
  // tests between conditions read treated against control, as on the board; the file keeps its own order
  const oriented = useMemo(() => (table.data ? orientTable(table.data, run?.order ?? [], run?.control ?? null) : null), [table.data, run?.order, run?.control]);
  const data = oriented?.table;
  const columns = useMemo(() => (data ? typeColumns(data) : []), [data]);
  const rows = useMemo(() => (data ? sortRows(data.rows, sort) : []), [data, sort]);
  const hidden = useMemo(() => chosenHidden ?? emptyColumns(columns, data?.rows ?? []), [chosenHidden, columns, data]);
  const visible = columns.filter((c) => !hidden.has(c.index));

  return (
    <div className={s.main}>
      <TableToolbar file={file} tool={tool} perSample={perSample} run={run} data={table.data} columns={columns} hidden={hidden} onHide={setHidden} charting={charting} onChart={setCharting} />
      {oriented && oriented.swapped > 0 && (
        <p className={s.orientNote}>
          Each pair reads as on Summary: the control (or the earlier condition) second, so δ above 0 means the first condition tends higher. {file.name} lists{" "}
          {oriented.swapped === 1 ? "one pair" : `${oriented.swapped} pairs`} the other way round, with the opposite sign.
        </p>
      )}
      {charting && data && (
        <div className={s.chart} role="region" aria-label={`Chart of ${file.name}`}>
          <TableChart table={data} tool={tool} conditions={run} />
        </div>
      )}
      {table.isPending ? (
        <div className={s.skeleton}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} height={22} />
          ))}
        </div>
      ) : table.isError ? (
        <div className={s.notice}>
          <Notice tone="error" title={`${file.name} could not be read`}>
            {table.error.message}. Download it and open it in a spreadsheet to check the file.
          </Notice>
        </div>
      ) : columns.length === 0 ? (
        <EmptyState title="This table is empty">The file has no header row.</EmptyState>
      ) : (
        <TableGrid
          file={file}
          tool={tool}
          visible={visible}
          rows={rows}
          shown={shown}
          sort={sort}
          onSort={setSort}
          onShowMore={() => setShown((n) => n + PAGE * 3)}
        />
      )}
    </div>
  );
}

interface ToolbarProps {
  file: RunFile;
  tool: AnalysisId | null;
  run?: ParentRun;
  /** The run's per-sample table: what the commands run on when the open table is not one to compare. */
  perSample: string | null;
  data: Table | undefined;
  columns: Column[];
  hidden: Set<number>;
  onHide: (hidden: Set<number>) => void;
  charting: boolean;
  onChart: (on: boolean) => void;
}

/** One row: the file name and shape, then the Analyse menu, the column picker and the download link. */
function TableToolbar({ file, tool, perSample, run, data, columns, hidden, onHide, charting, onChart }: ToolbarProps) {
  return (
    <div className={s.toolbar}>
      <div className={s.what}>
        <span className={s.name} title={file.name}>
          {fileLabel(file.name)}
        </span>
        {data && (
          <span className={s.dims}>
            {data.rows.length.toLocaleString("en-US")} rows, {columns.length} columns
          </span>
        )}
      </div>
      {data && <AnalyseMenu file={file} table={data} run={run} target={commandTarget(file, data, perSample)} charting={charting} onChart={onChart} />}
      {data && <ColumnPicker columns={columns.map((c) => ({ ...c, label: columnLabel(c.name, tool) }))} hidden={hidden} onChange={onHide} />}
      <SaveLink className={s.download} href={api.rawUrl(file.path, true)} filename={file.name}>
        <Download {...ICON} aria-hidden="true" />
        {SAVE_VERB} CSV
      </SaveLink>
    </div>
  );
}

interface GridProps {
  tool: AnalysisId | null;
  file: RunFile;
  visible: Column[];
  rows: Scalar[][];
  shown: number;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  onShowMore: () => void;
}

/** The sortable table of the first `shown` rows, with a button for more. */
function TableGrid({ file, tool, visible, rows, shown, sort, onSort, onShowMore }: GridProps) {
  return (
    <div className={s.scroll} tabIndex={0} aria-label={`${file.name} table`}>
      <table className={s.table}>
        <TableHead visible={visible} tool={tool} sort={sort} onSort={onSort} />
        <tbody>
          {rows.slice(0, shown).map((row, i) => (
            <tr key={i}>
              {visible.map((c) => {
                const text = cellText(row[c.index], c, tool);
                return (
                  <td key={c.index} className={clsx(c.type === "number" && s.num, c.type === "text" && s.text, text === "—" && s.missing)} title={titleOf(row[c.index], text) ?? (c.type === "text" ? text : undefined)}>
                    {text}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className={s.noRows}>The table has a header but no rows.</p>}
      {rows.length > shown && (
        <div className={s.more}>
          <Button variant="secondary" size="sm" onClick={onShowMore}>
            Show more rows ({(rows.length - shown).toLocaleString("en-US")} not shown)
          </Button>
        </div>
      )}
    </div>
  );
}

function TableHead({ visible, tool, sort, onSort }: { visible: Column[]; tool: AnalysisId | null; sort: Sort | null; onSort: (sort: Sort | null) => void }) {
  return (
    <thead>
      <tr>
        {visible.map((c) => {
          const on = sort?.column === c.index;
          return (
            <th
              key={c.index}
              scope="col"
              className={clsx(c.type === "number" && s.num)}
              aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
            >
              <button type="button" className={s.sortButton} title={c.name} onClick={() => onSort(nextSort(sort, c.index))}>
                <span>{columnLabel(c.name, tool)}</span>
                {on &&
                  (sort!.dir === "asc" ? (
                    <ArrowUp {...ICON_SM_STRONG} aria-hidden="true" />
                  ) : (
                    <ArrowDown {...ICON_SM_STRONG} aria-hidden="true" />
                  ))}
              </button>
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

/** Full precision on hover when the display rounds. */
const titleOf = (v: unknown, text: string) => (typeof v === "number" && String(v) !== text ? String(v) : undefined);

interface ColumnsProps {
  columns: (Column & { label: string })[];
  hidden: Set<number>;
  onChange: (h: Set<number>) => void;
}

function ColumnPicker({ columns, hidden, onChange }: ColumnsProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <span ref={anchor} className={s.pickerAnchor}>
        <Button
          variant="quiet"
          icon={<Columns3 {...ICON} />}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {hidden.size ? `Columns ${columns.length - hidden.size} of ${columns.length}` : "Columns"}
        </Button>
      </span>
      {open && <ColumnPanel anchor={anchor} onClose={close} columns={columns} hidden={hidden} onChange={onChange} />}
    </>
  );
}

/** The column picker's open panel: placed under its anchor, dismissed by Escape or a click outside. */
function ColumnPanel({ anchor, onClose, columns, hidden, onChange }: ColumnsProps & { anchor: RefObject<HTMLSpanElement>; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const pos = usePopoverPosition(anchor, panel);
  usePopoverDismissal(panel, anchor, onClose);

  const toggle = (i: number) => {
    const next = new Set(hidden);
    if (next.has(i)) next.delete(i);
    else if (columns.length - next.size > 1) next.add(i); // keep at least one column
    onChange(next);
  };

  return (
    <div ref={panel} className={s.picker} role="dialog" aria-label="Choose columns" style={pos ?? { visibility: "hidden" }}>
      <div className={s.pickerHead}>
        <button type="button" className={s.linkButton} onClick={() => onChange(new Set())} disabled={hidden.size === 0}>
          Show all
        </button>
      </div>
      <ul className={s.pickerList}>
        {columns.map((c) => (
          <li key={c.index}>
            <label className={s.check}>
              <input type="checkbox" checked={!hidden.has(c.index)} onChange={() => toggle(c.index)} />
              <span title={c.name}>{c.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
