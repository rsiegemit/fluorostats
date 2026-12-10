// A sample sheet beside the stacks (samples.csv, a .tsv or an .xlsx) whose rows name each file's condition:
// offered as a way to fill when the folders and file names do not say the conditions.

import type { Listing, Table } from "@/api/types";
import { basename, fileStem, listed } from "@/lib/format";
import { isBlankName, naturalCompare } from "@/features/library/libraryModel";
import { orderedSeries } from "@/features/commands/commandModel";
import { colorAt } from "./stackEdits";
import { type Condition, makeStack, newId } from "./model";
import { type Filled, withControl } from "./fill";

/** A file that may be a sample sheet. */
const SHEET = /\.(?:csv|tsv|xlsx)$/i;

/** The sample sheets of a listing: its table files. */
export const sheetsIn = (listing: Listing): string[] => listing.entries.filter((e) => e.kind !== "folder" && SHEET.test(e.name)).map((e) => e.path);

/** Column headers that name the condition. */
const CONDITION_HEADER = /^(?:conditions?|groups?|treatments?|genotypes?|sample[\s_-]?types?|class(?:es)?|cohorts?|arms?|doses?)$/i;

/** A file's names a sheet may use for it: with its extension or without ("img001.ome.tif", "img001"), case ignored. */
const namesOf = (path: string) => [basename(path), fileStem(basename(path))].map((n) => n.toLowerCase());

/** How a sheet names the stacks' conditions: each matched stack's condition, and the columns it read. */
export interface SheetReading {
  conditions: Map<string, string>;
  fileColumn: string;
  conditionColumn: string;
}

/**
 * The sheet's reading of `stacks`: the column whose cells name the most stacks (at least two, and half of them) is the
 * file column; the condition column is the one headed so ("condition", "group", "treatment" …), else the first other
 * column of text that holds two or more names, each shared by several rows. Null when the sheet names too few stacks
 * or no column reads like conditions: then nothing is offered.
 */
export function readSheet(table: Table, stacks: readonly string[]): SheetReading | null {
  const byName = new Map(stacks.flatMap((p) => namesOf(p).map((n) => [n, p] as const)));
  const cell = (r: readonly unknown[], i: number) => (r[i] === null || r[i] === undefined ? "" : String(r[i]).trim());
  const matched = (i: number) => table.rows.filter((r) => byName.has(basename(cell(r, i)).toLowerCase())).length;
  const counts = table.columns.map((_, i) => matched(i));
  const file = counts.indexOf(Math.max(0, ...counts));
  if (file < 0 || counts[file]! < Math.max(2, stacks.length / 2)) return null;
  const labels = (i: number) => {
    const values = table.rows.map((r) => cell(r, i)).filter(Boolean);
    const distinct = new Set(values);
    return values.every((v) => Number.isNaN(Number(v))) && distinct.size >= 2 && distinct.size < values.length;
  };
  const others = table.columns.map((_, i) => i).filter((i) => i !== file);
  const condition = others.find((i) => CONDITION_HEADER.test(table.columns[i]!.trim()) && labels(i)) ?? others.find(labels);
  if (condition === undefined) return null;
  const conditions = new Map(
    table.rows.flatMap((r) => {
      const path = byName.get(basename(cell(r, file)).toLowerCase());
      return path && cell(r, condition) ? [[path, cell(r, condition)] as const] : [];
    }),
  );
  return { conditions, fileColumn: table.columns[file]!, conditionColumn: table.columns[condition]! };
}

/**
 * The experiment the sheet names: a condition per name in its condition column (a dose or time series in its own order,
 * else natural order), each with its stacks. Rows whose condition says blank ("blank", "no dye") are every condition's
 * blanks for an analysis that `usesBlanks`. Stacks the sheet does not name are left out, with a note.
 */
export function conditionsFromSheet(folder: string, stacks: readonly string[], reading: SheetReading, sheetName: string, usesBlanks: boolean): Filled {
  const named = [...reading.conditions.values()];
  const blankNames = usesBlanks ? new Set(named.filter((n) => isBlankName(n))) : new Set<string>();
  const blanks = [...reading.conditions].flatMap(([p, n]) => (blankNames.has(n) ? [p] : []));
  const sorted = [...new Set(named.filter((n) => !blankNames.has(n)))].sort(naturalCompare);
  const names = orderedSeries(sorted, null) ?? sorted;
  const conditions = names.map(
    (name, i): Condition => ({
      id: newId("c"),
      name,
      color: colorAt(i),
      blanks,
      stacks: [...reading.conditions]
        .filter(([, n]) => n === name)
        .map(([p]) => p)
        .sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))))
        .map((p) => makeStack(p)),
    }),
  );
  const missing = stacks.filter((p) => !reading.conditions.has(p));
  const notes = [`The conditions are those ${sheetName} names, in its column “${reading.conditionColumn}”.`];
  if (missing.length) notes.push(`${missing.length === 1 ? basename(missing[0]!) : `${missing.length} stacks`} ${missing.length === 1 ? "is" : "are"} not in ${sheetName}, so ${missing.length === 1 ? "it was" : "they were"} left out${missing.length > 1 && missing.length <= 3 ? ` (${listed(missing.map((p) => basename(p)))})` : ""}.`);
  return { draft: withControl(conditions, folder), notes, nested: "sheet", sheet: sheetName };
}
