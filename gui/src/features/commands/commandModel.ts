// The table and stack commands (stats, power, figure, agreement, validate, project, render) as the
// dialogs that run them see them: which settings a command or figure kind shows,
// what they start at, what a table offers its column settings, and where the
// outputs go. Pure functions; the catalog (`GET /api/commands`) owns every fact.

import type { Command, CommandId, Param, Table, Variant } from "@/api/types";
import { defaultValues, type SettingValues, type TableContext } from "@/components";
import { typeColumns } from "@/features/results/tableModel";
import { basename, dirname } from "@/lib/format";

const COMMAND_IDS: readonly string[] = ["stats", "power", "figure", "project", "render", "agreement", "validate", "join"] satisfies CommandId[];

export const isCommandId = (t: unknown): t is CommandId => typeof t === "string" && COMMAND_IDS.includes(t);

/** The first of `candidates` that `columns` has. */
export const firstPresent = (candidates: readonly unknown[], columns: readonly string[]): string | null =>
  (candidates.find((c) => typeof c === "string" && columns.includes(c)) as string | undefined) ?? null;

/** The settings a command (or one of its figure kinds) shows. */
export const formParams = (cmd: Command, variant: Variant | null): Param[] =>
  variant ? cmd.params.filter((p) => variant.takes.includes(p.name)) : cmd.params;

/** Where a column setting starts: the kind's own default, else the command's fallback columns, when the table has it. */
function columnStart(cmd: Command, variant: Variant | null, name: string, columns: readonly string[]): string | null {
  return firstPresent([variant?.defaults[name], ...(cmd.column_defaults[name] ?? [])], columns);
}

/** An order setting's start: every group, in the order they first appear in the table. */
export const orderStart = (cmd: Command, groups: readonly string[]): SettingValues =>
  Object.fromEntries(cmd.params.filter((p) => p.kind === "order").map((p) => [p.name, groups.join(", ")]));

/** A form's first values: the catalog defaults, column settings preset to the column the command would use, an order to the table's groups. */
export function initialValues(cmd: Command, variant: Variant | null, columns: readonly string[], given: SettingValues = {}, groups: readonly string[] = []): SettingValues {
  const params = formParams(cmd, variant);
  const values = defaultValues(params);
  for (const p of params) if (p.kind === "column") values[p.name] = columnStart(cmd, variant, p.name, columns);
  return { ...values, ...orderStart(cmd, groups), ...given };
}

/** The distinct non-empty values of column `i`, as text, in order of first appearance. */
function distinct(table: Table, i: number): string[] {
  const out: string[] = [];
  if (i >= 0)
    for (const r of table.rows) {
      const v = r[i];
      if (v !== null && v !== undefined && v !== "" && !out.includes(String(v))) out.push(String(v));
    }
  return out;
}

/**
 * What a table offers the column settings: its columns, its numeric ones, the groups of
 * `groupColumn`, and the values a row filter can keep. Filters take text columns only:
 * the command compares values as pandas writes them, which a number or yes/no read back
 * from the table may not match (1.0 is "1.0" there, true is "True").
 */
export function tableContext(table: Table, groupColumn: string | null): TableContext {
  const typed = typeColumns(table);
  const groups = distinct(table, groupColumn === null ? -1 : table.columns.indexOf(groupColumn));
  const text = typed.filter((c) => c.type === "text").map((c) => c.name);
  const values = Object.fromEntries(text.map((c) => [c, distinct(table, table.columns.indexOf(c))]).filter(([, vs]) => vs!.length > 0));
  return { columns: table.columns, numeric: typed.filter((c) => c.type === "number").map((c) => c.name), groups, values };
}

/** The group column a form's values name, or the one the command falls back on. */
export const groupColumnOf = (cmd: Command, values: SettingValues, columns: readonly string[]): string | null =>
  typeof values.group === "string" && values.group ? values.group : firstPresent(cmd.column_defaults.group ?? [], columns);

const stem = (path: string) => basename(path).replace(/\.[^.]+$/, "");

/** The folder a run writes, beside its input (the server picks "<name> 2", … when it is taken). */
export function defaultOutput(id: CommandId, input: string, variant: string | null): string {
  const names: Record<CommandId, string> = {
    stats: `${stem(input)} statistics`,
    power: `${stem(input)} sample size`,
    figure: `${stem(input)} ${variant ?? "figure"}`,
    project: `${stem(input)} panels`,
    render: `${stem(input)} 3D`,
    agreement: `${stem(input)} agreement`,
    validate: `${stem(input)} scores`,
    join: `${stem(input)} joined`,
  };
  return `${dirname(input)}/${names[id]}`;
}

/** The column settings a figure kind cannot draw without that name no column of the table, as what to do. */
export function missingColumns(params: readonly Param[], values: SettingValues, variant: Variant | null, columns: readonly string[]): string[] {
  const shown = new Map(params.map((p) => [p.name, p]));
  return (variant?.required ?? []).flatMap((name) => {
    const p = shown.get(name);
    const column = values[name] || variant?.defaults[name];
    if (!p || (typeof column === "string" && columns.includes(column))) return [];
    return [column ? `Choose ${p.label}: this table has no column “${String(column)}”.` : `Choose ${p.label}.`];
  });
}

/** The columns of the first table that the second has too, in the first's order. */
export const sharedColumns = (first: readonly string[], second: readonly string[]): string[] => first.filter((c) => second.includes(c));

/** The column that most likely names each sample in both tables, to match rows on; none when no such column is shared. */
export function joinKeys(shared: readonly string[]): string[] {
  const key = firstPresent(["stack", "sample", "file", "label", "name"], shared);
  return key ? [key] : [];
}

/** A run's name in Jobs and Results: what it did, to what. */
export const jobLabel = (cmd: Pick<Command, "title">, input: string, variant: Pick<Variant, "label"> | null = null) =>
  `${variant ? `${cmd.title} (${variant.label})` : cmd.title}: ${basename(input)}`;
