import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Columns3, Download, Table2 } from "lucide-react";
import { api } from "@/api/client";
import { useTable } from "@/api/hooks";
import type { RunFile, Scalar, Table } from "@/api/types";
import { Button, EmptyState, Notice, Skeleton } from "@/components";
import { fmtBytes } from "@/lib/format";
import { formatCell, nextSort, sortRows, typeColumns, type Column, type Sort } from "./tableModel";
import s from "./TablesTab.module.css";

const PAGE = 300;

/** Every CSV of the run: pick one, sort, choose columns, download. */
export function TablesTab({ files }: { files: RunFile[] }) {
  const [chosen, setChosen] = useState<string | null>(files[0]?.path ?? null);
  const file = files.find((f) => f.path === chosen) ?? files[0] ?? null;
  if (!file) return <EmptyState icon={<Table2 size={28} strokeWidth={1.5} />} title="No tables">This run wrote no CSV files.</EmptyState>;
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
          >
            <span className={s.fileName}>{f.name}</span>
            <span className={s.fileSize}>{fmtBytes(f.size)}</span>
          </button>
        ))}
      </nav>
      <DataTable key={file.path} file={file} />
    </div>
  );
}

function DataTable({ file }: { file: RunFile }) {
  const table = useTable(file.path);
  const [sort, setSort] = useState<Sort | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const columns = useMemo(() => (table.data ? typeColumns(table.data) : []), [table.data]);
  const rows = useMemo(() => (table.data ? sortRows(table.data.rows, sort) : []), [table.data, sort]);
  const visible = columns.filter((c) => !hidden.has(c.index));

  return (
    <div className={s.main}>
      <TableToolbar file={file} data={table.data} columns={columns} hidden={hidden} onHide={setHidden} />
      {table.data?.truncated && (
        <div className={s.notice}>
          <Notice tone="info">Showing the first {table.data.rows.length.toLocaleString("en-US")} rows. Download the CSV for all of them.</Notice>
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
  data: Table | undefined;
  columns: Column[];
  hidden: Set<number>;
  onHide: (hidden: Set<number>) => void;
}

/** The file name and shape, the column picker and the download link. */
function TableToolbar({ file, data, columns, hidden, onHide }: ToolbarProps) {
  return (
    <div className={s.toolbar}>
      <div className={s.what}>
        <span className={s.name}>{file.name}</span>
        {data && (
          <span className={s.dims}>
            {data.rows.length.toLocaleString("en-US")} rows, {columns.length} columns
          </span>
        )}
      </div>
      {data && <ColumnPicker columns={columns} hidden={hidden} onChange={onHide} />}
      <a className={s.download} href={api.rawUrl(file.path, true)} download={file.name}>
        <Download size={14} strokeWidth={1.75} aria-hidden="true" />
        Download CSV
      </a>
    </div>
  );
}

interface GridProps {
  file: RunFile;
  visible: Column[];
  rows: Scalar[][];
  shown: number;
  sort: Sort | null;
  onSort: (sort: Sort | null) => void;
  onShowMore: () => void;
}

/** The sortable table of the first `shown` rows, with a button for more. */
function TableGrid({ file, visible, rows, shown, sort, onSort, onShowMore }: GridProps) {
  return (
    <div className={s.scroll} tabIndex={0} aria-label={`${file.name} table`}>
      <table className={s.table}>
        <TableHead visible={visible} sort={sort} onSort={onSort} />
        <tbody>
          {rows.slice(0, shown).map((row, i) => (
            <tr key={i}>
              {visible.map((c) => {
                const text = formatCell(row[c.index], c);
                return (
                  <td key={c.index} className={clsx(c.type === "number" && s.num, text === "—" && s.missing)} title={titleOf(row[c.index], text)}>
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

function TableHead({ visible, sort, onSort }: { visible: Column[]; sort: Sort | null; onSort: (sort: Sort | null) => void }) {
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
              <button type="button" className={s.sortButton} onClick={() => onSort(nextSort(sort, c.index))}>
                <span>{c.name}</span>
                {on &&
                  (sort!.dir === "asc" ? (
                    <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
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

/** Open state, placement and dismissal (Escape, a click outside) of the column picker's panel. */
function usePickerPanel() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const r = button.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector("input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.querySelector("button")?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return { open, setOpen, button, panel, pos };
}

function ColumnPicker({ columns, hidden, onChange }: { columns: Column[]; hidden: Set<number>; onChange: (h: Set<number>) => void }) {
  const { open, setOpen, button, panel, pos } = usePickerPanel();

  const toggle = (i: number) => {
    const next = new Set(hidden);
    if (next.has(i)) next.delete(i);
    else if (columns.length - next.size > 1) next.add(i); // keep at least one column
    onChange(next);
  };

  return (
    <>
      <span ref={button} className={s.pickerAnchor}>
        <Button
          variant="ghost"
          size="sm"
          icon={<Columns3 size={14} strokeWidth={1.75} />}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {hidden.size ? `Columns ${columns.length - hidden.size} of ${columns.length}` : "Columns"}
        </Button>
      </span>
      {open && (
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
                  <span>{c.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
