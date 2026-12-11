import { useState, type ReactNode } from "react";
import clsx from "clsx";
import { Calculator, ChartColumn, Columns3, Scale, TrendingUp, Users, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { useTable } from "@/api/hooks";
import type { CommandId, Table } from "@/api/types";
import { Button, Dialog, Notice, Skeleton, type SettingValues } from "@/components";
import { basename } from "@/lib/format";
import { formatCell, typeColumns } from "@/features/results/tableModel";
import { columnLabel } from "@/features/results/columnNames";
import { TOOLS } from "@/features/results/board/tools";
import { CommandDialog } from "./CommandDialog";
import s from "./Commands.module.css";
import t from "@/features/results/TablesTab.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";

/** What can be run on a table: statistics (and a trend across ordered groups), sample-size planning, a figure,
    the agreement of two methods, a join; `given` starts the command's settings. */
export const TABLE_COMMANDS: { id: CommandId; key: string; text: string; icon: ReactNode; given?: SettingValues }[] = [
  { id: "stats", key: "compare", text: `${TOOLS.compare.name}…`, icon: <Calculator {...ICON} /> },
  { id: "stats", key: "trend", text: `${TOOLS.trend.name}…`, icon: <TrendingUp {...ICON} />, given: { analyses: ["trend"] } },
  { id: "figure", key: "figure", text: `${TOOLS.figure.name}…`, icon: <ChartColumn {...ICON} /> },
  { id: "power", key: "power", text: `${TOOLS.plan.name}…`, icon: <Users {...ICON} /> },
  { id: "agreement", key: "agreement", text: `${TOOLS.agreement.name}…`, icon: <Scale {...ICON} /> },
  // e.g. manual counts beside a run's table, which Agreement of two methods then compares
  { id: "join", key: "join", text: "Add another table's columns…", icon: <Columns3 {...ICON} /> },
];

/** Rows shown before choosing what to run: enough to see the columns are read right. */
const PREVIEW_ROWS = 6;

/** The table as it was read (`table_io`: any separator, decimal commas, units in its headers): its first `limit`
    rows, or (on its own page) every row read. */
function TablePreview({ table, limit }: { table: Table; limit?: number }) {
  const columns = typeColumns(table);
  const total = table.total ?? table.rows.length;
  const shown = Math.min(limit ?? table.rows.length, table.rows.length);
  const size = `${total} ${total === 1 ? "row" : "rows"} and ${columns.length} ${columns.length === 1 ? "column" : "columns"}`;
  return (
    <>
      <p className={s.note}>{shown < total ? `${size}; the first ${shown} rows:` : limit === undefined ? size : `${size}:`}</p>
      <div className={clsx(t.scroll, limit === undefined && s.pageTable)} tabIndex={0} role="region" aria-label={shown < total ? "The table's first rows" : "The table"}>
        <table className={t.table}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.index} scope="col" title={c.name}>
                  {/* the heading in words, padded apart from the next (the file's own name on hover) */}
                  <span className={s.previewHead}>{columnLabel(c.name, null)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, shown).map((r, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.index} className={c.type === "text" ? t.text : t.num}>
                    {formatCell(r[c.index], c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const TABLE_HINT = "One row per sample, with a column naming its group: check it reads right, then choose what to do.";
type TableCommand = (typeof TABLE_COMMANDS)[number];

/** The table as read (or why it could not be), its first `limit` rows or all of them. */
function TableBody({ path, limit }: { path: string; limit?: number }) {
  const table = useTable(path);
  if (table.isError)
    return (
      <Notice tone="error" title={`${basename(path)} could not be read`}>
        {table.error.message}
      </Notice>
    );
  return table.data ? <TablePreview table={table.data} limit={limit} /> : <Skeleton height={PLACEHOLDER.table} />;
}

/** What can be run on the table, each opening its settings; none until the table is read. */
function TableCommands({ path, onChoose }: { path: string; onChoose: (c: TableCommand) => void }) {
  const ready = !!useTable(path).data;
  return (
    <div className={s.actions}>
      {TABLE_COMMANDS.map((a) => (
        <Button key={a.key} variant="secondary" icon={a.icon} onClick={() => onChoose(a)} disabled={!ready}>
          {a.text}
        </Button>
      ))}
    </div>
  );
}

/** A table picked in the library or opened from Search: see it as it was read, then choose what to run on it and set it up. */
export function TableDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<TableCommand | null>(null);
  if (chosen) return <CommandDialog command={chosen.id} input={path} given={chosen.given} onClose={onClose} />;
  return (
    <Dialog wide title={basename(path)} subtitle={TABLE_HINT} onClose={onClose}>
      <TableBody path={path} limit={PREVIEW_ROWS} />
      <TableCommands path={path} onChoose={setChosen} />
    </Dialog>
  );
}

/** A table opened ("Open a table…"), on its own page in place of a run: its name, every row read, what to run
    on it above them, and the way back to the runs. A command's settings open over the page, which stays. */
export function TablePage({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<TableCommand | null>(null);
  return (
    <section className={s.page} aria-labelledby="table-page-title">
      <header className={s.pageHead}>
        <div className={s.pageTitles}>
          <h1 id="table-page-title" className={s.pageTitle} title={path}>
            {basename(path)}
          </h1>
          <p className={s.note}>{TABLE_HINT}</p>
        </div>
        <Button size="sm" variant="quiet" icon={<X {...ICON} />} onClick={onClose} aria-label="Close the table">
          Close
        </Button>
      </header>
      <TableCommands path={path} onChoose={setChosen} />
      <TableBody path={path} />
      {chosen && <CommandDialog command={chosen.id} input={path} given={chosen.given} onClose={() => setChosen(null)} />}
    </section>
  );
}
