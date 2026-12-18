import type { ReactNode } from "react";
import { TableScroll } from "./TableScroll";
import { useTable } from "@/api/hooks";
import type { AnalysisId, RunFile, Table } from "@/api/types";
import { bootstrapPhrase, cellText } from "./columnNames";

/** The bootstrap settings a table repeats on every row, said once as a phrase (`bootstrapPhrase`). */
const BOOTSTRAP = ["method", "agg", "ci", "seed", "n_boot"];
import { Notice, Skeleton } from "@/components";
import { formatCell, numeratorFirst, typeColumns, cellColumn, cellUnit } from "./tableModel";
import ct from "./ContrastsTable.module.css";
import s from "./CommandSummary.module.css";
import { PLACEHOLDER } from "./chartMargins";
import { columnLabel } from "@/lib/columnLabel";
import { MISSING, unitAfter } from "@/lib/format";

/** A results table's own cells (optionally only some rows) as a chart's data table. */
export function tableData(table: Table, keep: (row: Table["rows"][number]) => boolean = () => true) {
  const cols = typeColumns(table);
  return { columns: table.columns, rows: table.rows.filter(keep).map((r) => cols.map((c) => formatCell(r[c.index], c))) };
}


/** A table a section reads, with its loading and error states. */
export function WithTable({ file, children }: { file: RunFile; children: (t: Table) => ReactNode }) {
  const table = useTable(file.path);
  if (table.isPending) return <Skeleton height={PLACEHOLDER.table} />;
  if (table.isError)
    return (
      <Notice tone="error" title={`${file.name} could not be read`}>
        {table.error.message}
      </Notice>
    );
  return <>{children(table.data)}</>;
}

/** A results table as written, without the columns that repeat one fact on every row (named below it); `caption` names it
    for a screen reader's list of tables (r13 a11y L10). */
export function PlainTable({ table, caption, tool = null }: { table: Table; caption: string; tool?: AnalysisId | null }) {
  const same = (c: string) => new Set(table.rows.map((r) => r[table.columns.indexOf(c)])).size === 1;
  const repeated = ["test", "correction", "method", "agg", "ci", "seed", "n_boot"].filter((c) => table.columns.includes(c) && same(c));
  const cols = numeratorFirst(typeColumns(table)).filter((c) => !repeated.includes(c.name));
  const metricAt = cols.find((c) => c.name === "metric" && c.type === "text")?.index ?? null;
  const first = (c: string) => table.rows[0]?.[table.columns.indexOf(c)];
  const boot = bootstrapPhrase(Object.fromEntries(repeated.filter((c) => BOOTSTRAP.includes(c)).map((c) => [c, first(c)])));
  const each = boot ? repeated.filter((c) => !BOOTSTRAP.includes(c)) : repeated;
  const facts = [...each.map((c) => `${columnLabel(c, tool)}: ${cellText(first(c), { name: c, index: 0, type: "text", integer: false }, tool) || MISSING}`), ...(boot ? [boot] : [])];
  return (
    <div className={ct.wrap}>
      <TableScroll label={caption}>
        <table className={ct.table}>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.name} scope="col" className={c.type === "number" ? ct.r : undefined}>
                  {c.label ?? columnLabel(c.name, tool)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => {
                  // a long table's statistic cell at its row's measure's precision and unit, as Tables shows it
                  const at = cellColumn(c, r, metricAt);
                  const unit = cellUnit(c, at, tool);
                  const text = cellText(r[c.index], at, tool, undefined, (name) => r[table.columns.indexOf(name)]);
                  return (
                    <td key={c.name} className={c.type === "number" ? ct.r : c.type === "text" ? ct.text : undefined}>
                      {unitAfter(text, unit)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {facts.length > 0 && <p className={s.facts}>{facts.join("; ")}</p>}
    </div>
  );
}
