import { useState, type ReactNode } from "react";
import clsx from "clsx";
import { Calculator, ChartColumn, Columns3, Scale, TrendingUp, Users, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { useTable } from "@/api/hooks";
import type { CommandId, Table } from "@/api/types";
import { Button, Dialog, Notice, Skeleton, type SettingValues } from "@/components";
import { basename, upperFirst } from "@/lib/format";
import { formatCell, typeColumns } from "@/features/results/tableModel";
import { cellText } from "@/features/results/columnNames";
import { TOOLS } from "@/lib/tools";
import { CommandDialog } from "./CommandDialog";
import { distinct, groupingColumns, tableContext } from "./commandModel";
import { trendMinGroups } from "@/lib/trendMin";
import s from "./Commands.module.css";
import t from "@/features/results/TablesTab.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";
import { columnLabel } from "@/lib/columnLabel";

/** What can be run on a table: statistics (and a trend across ordered groups), sample-size planning, a figure,
    the agreement of two methods, a join; `given` starts the command's settings. `needs` is what each asks of the
    table's columns (how many hold numbers, how many name each row's group, the most groups one of them names): a
    test, plan or per-sample figure needs groups to set apart, a trend `trendMinGroups` of them (r15 paper G7); the
    agreement of two methods needs two measures of the same rows and no groups (one row per image, one column per
    method); a join needs only rows, its shared key chosen with the other table. */
export const TABLE_COMMANDS: { id: CommandId; key: string; text: string; icon: ReactNode; given?: SettingValues; needs: (numbers: number, groups: number, levels: number) => boolean }[] = [
  { id: "stats", key: "compare", text: `${TOOLS.compare.name}…`, icon: <Calculator {...ICON} />, needs: (n, g) => n > 0 && g > 0 },
  { id: "stats", key: "trend", text: `${TOOLS.trend.name}…`, icon: <TrendingUp {...ICON} />, given: { analyses: ["trend"] }, needs: (n, g, levels) => n > 0 && g > 0 && levels >= trendMinGroups() },
  { id: "figure", key: "figure", text: `${TOOLS.figure.name}…`, icon: <ChartColumn {...ICON} />, needs: (n, g) => n > 0 && g > 0 },
  { id: "power", key: "power", text: `${TOOLS.plan.name}…`, icon: <Users {...ICON} />, needs: (n, g) => n > 0 && g > 0 },
  { id: "agreement", key: "agreement", text: `${TOOLS.agreement.name}…`, icon: <Scale {...ICON} />, needs: (n) => n >= 2 },
  // e.g. manual counts beside a run's table, which Agreement of two methods then compares
  { id: "join", key: "join", text: "Add another table's columns…", icon: <Columns3 {...ICON} />, needs: () => true },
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
                    {/* a number as the run's tables show it, a share in % under its "%" heading; text as written */}
                    {typeof r[c.index] === "number" ? cellText(r[c.index], c, null, undefined, (name) => r[table.columns.indexOf(name)]) : formatCell(r[c.index], c)}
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
  // the engine's words after its "cannot read <name>: ", which the title already says (r15 paper G5)
  if (table.isError)
    return (
      <Notice tone="error" title={`${basename(path)} could not be read`}>
        {table.error.message.replace(/^cannot read [^:]+: /, "")}
      </Notice>
    );
  return table.data ? <TablePreview table={table.data} limit={limit} /> : <Skeleton height={PLACEHOLDER.table} />;
}

/**
 * Why a table read cannot run every tool, in words, and the keys of the tools it can (each command's `needs`): an
 * empty table (no rows or no columns) runs none; one with no column of numbers only takes another table's columns;
 * one with no column naming each row's group (`groupingColumns`) can still check two measures' agreement. A column
 * numbering or naming each row (`tableContext` ids) is no measure (r14 paper G3). A table with groups and a single
 * measure runs all but the agreement of two, with no notice: `why` is empty and the button says why it is off
 * (r14 paper R2). Null when every tool can run on it.
 */
export function tableProblem(table: Table): { why: string; allowed: ReadonlySet<string> } | null {
  if (table.columns.length === 0 || table.rows.length === 0) return { why: "This table is empty: it has no rows to analyse.", allowed: new Set() };
  const ids = new Set(tableContext(table, null).ids);
  const numbers = typeColumns(table).filter((c) => c.type === "number" && !ids.has(c.name) && table.rows.some((r) => typeof r[c.index] === "number")).length;
  const grouping = groupingColumns(table);
  const groups = grouping.length;
  const levels = Math.max(0, ...grouping.map((name) => distinct(table, table.columns.indexOf(name)).length));
  const allowed = new Set(TABLE_COMMANDS.filter((c) => c.needs(numbers, groups, levels)).map((c) => c.key));
  if (allowed.size === TABLE_COMMANDS.length) return null;
  if (!numbers) return { why: "This table has no column of numbers, so there is nothing to test or draw. Add another table's columns, or open a table of measurements.", allowed };
  if (groups > 0) return { why: "", allowed };
  // a column naming the one group every row is in does name the groups: there is one (r15 paper G6)
  const one = typeColumns(table).find((c) => c.type === "text" && !ids.has(c.name) && table.rows.length > 1 && distinct(table, c.index).length === 1);
  const noGroups = one
    ? `Every row is in one group (${distinct(table, one.index)[0]}): there is nothing to compare`
    : "No column names each row's group (a column of a few names, each shared by several rows), so there are no groups to compare";
  const addGroups = one ? "" : "add another table's columns that name them";
  if (allowed.has("agreement"))
    return { why: `${noGroups}. Two measures of the same rows (two methods, one row per image) can still be checked with ${TOOLS.agreement.name}${addGroups && `; to compare groups, ${addGroups}`}.`, allowed };
  return { why: `${noGroups}.${addGroups && ` ${upperFirst(addGroups)}.`}`, allowed };
}

/** Why a tool is off on a table that runs the others (it has groups): the agreement, short of a second measure; a trend,
    short of groups, in its dialog's words. */
const offWhy = (key: string): string | undefined =>
  key === "agreement" ? "Needs two measures of the same rows" : key === "trend" ? `A trend needs ${trendMinGroups()} or more groups` : undefined;

/** The page's hint to check the table and choose what to do; none when nothing can be run on it (r13 ood L15), nor where a notice
    says what the table lacks (a column of numbers, a column of groups): never "One row per sample…" above "Nothing to analyse yet" (r14 ood L15). */
function useTableHint(path: string): string | undefined {
  const read = useTable(path);
  const table = read.data;
  const problem = table ? tableProblem(table) : null;
  // nor above a table that could not be read (r15 paper G5)
  return read.isError || (problem && (problem.allowed.size === 0 || problem.why)) ? undefined : TABLE_HINT;
}

/** What can be run on the table, each opening its settings; none until the table is read, and none it cannot run on (`tableProblem`), with why. */
function TableCommands({ path, onChoose }: { path: string; onChoose: (c: TableCommand) => void }) {
  const table = useTable(path).data;
  const problem = table ? tableProblem(table) : null;
  return (
    <>
      {problem?.why && <Notice title={problem.allowed.has("agreement") ? "No groups to compare" : "Nothing to analyse yet"}>{problem.why}</Notice>}
      <div className={s.actions}>
        {TABLE_COMMANDS.map((a) => (
          <Button
            key={a.key}
            variant="secondary"
            icon={a.icon}
            onClick={() => onChoose(a)}
            disabled={!table || (!!problem && !problem.allowed.has(a.key))}
            title={problem && !problem.why && !problem.allowed.has(a.key) ? offWhy(a.key) : undefined}
          >
            {a.text}
          </Button>
        ))}
      </div>
    </>
  );
}

/** A table picked in the library or opened from Search: see it as it was read, then choose what to run on it and set it up. */
export function TableDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<TableCommand | null>(null);
  const hint = useTableHint(path);
  if (chosen) return <CommandDialog command={chosen.id} input={path} given={chosen.given} onClose={onClose} />;
  return (
    <Dialog wide title={basename(path)} subtitle={hint} onClose={onClose}>
      <TableBody path={path} limit={PREVIEW_ROWS} />
      <TableCommands path={path} onChoose={setChosen} />
    </Dialog>
  );
}

/** A table opened ("Open a table…"), on its own page in place of a run: its name, every row read, what to run
    on it above them, and the way back to the runs. A command's settings open over the page, which stays. */
export function TablePage({ path, onClose }: { path: string; onClose: () => void }) {
  const [chosen, setChosen] = useState<TableCommand | null>(null);
  const hint = useTableHint(path);
  return (
    <section className={s.page} aria-labelledby="table-page-title">
      <header className={s.pageHead}>
        <div className={s.pageTitles}>
          <h1 id="table-page-title" className={s.pageTitle} title={path}>
            {basename(path)}
          </h1>
          {hint && <p className={s.note}>{hint}</p>}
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
