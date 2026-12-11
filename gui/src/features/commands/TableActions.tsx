import { useState, type ReactNode } from "react";
import { Calculator, ChartColumn, Columns3, Scale, TrendingUp, Users } from "lucide-react";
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

/** What can be run on a table: statistics (and a trend across ordered groups), sample-size planning, a figure,
    the agreement of two methods, a join; `given` starts the command's settings. */
export const TABLE_COMMANDS: { id: CommandId; key: string; text: string; icon: ReactNode; given?: SettingValues }[] = [
  { id: "stats", key: "compare", text: "Compare groups…", icon: <Calculator {...ICON} /> },
  { id: "stats", key: "trend", text: "Trend across groups…", icon: <TrendingUp {...ICON} />, given: { analyses: ["trend"] } },
  { id: "figure", key: "figure", text: `${TOOLS.figure.name}…`, icon: <ChartColumn {...ICON} /> },
  { id: "power", key: "power", text: `${TOOLS.plan.name}…`, icon: <Users {...ICON} /> },
  { id: "agreement", key: "agreement", text: `${TOOLS.agreement.name}…`, icon: <Scale {...ICON} /> },
  // e.g. manual counts beside a run's table, which Agreement of two methods then compares
  { id: "join", key: "join", text: "Add another table's columns…", icon: <Columns3 {...ICON} /> },
];

/** Rows shown before choosing what to run: enough to see the columns are read right. */
const PREVIEW_ROWS = 6;

/** The table as it was read (`table_io`: any separator, decimal commas, units in its headers), its first rows. */
function TablePreview({ table }: { table: Table }) {
  const columns = typeColumns(table);
  const total = table.total ?? table.rows.length;
  return (
    <>
      <p className={s.note}>{`${total} ${total === 1 ? "row" : "rows"} and ${columns.length} ${columns.length === 1 ? "column" : "columns"}${total > PREVIEW_ROWS ? `; the first ${PREVIEW_ROWS} rows:` : ":"}`}</p>
      <div className={t.scroll} tabIndex={0} role="region" aria-label="The table's first rows">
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
            {table.rows.slice(0, PREVIEW_ROWS).map((r, i) => (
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

/** A table picked in the library or opened from Search: see it as it was read, then choose what to run on it and set it up. */
export function TableDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<(typeof TABLE_COMMANDS)[number] | null>(null);
  const table = useTable(path);
  if (chosen) return <CommandDialog command={chosen.id} input={path} given={chosen.given} onClose={onClose} />;
  return (
    <Dialog wide title={basename(path)} subtitle="One row per sample, with a column naming its group: check it reads right, then choose what to do." onClose={onClose}>
      {table.isError ? (
        <Notice tone="error" title={`${basename(path)} could not be read`}>
          {table.error.message}
        </Notice>
      ) : table.data ? (
        <TablePreview table={table.data} />
      ) : (
        <Skeleton height={120} />
      )}
      <div className={s.actions}>
        {TABLE_COMMANDS.map((a) => (
          <Button key={a.key} variant="secondary" icon={a.icon} onClick={() => setChosen(a)} disabled={!table.data}>
            {a.text}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}
