// A run's table read by column name, one way for every results model: a missing column, an empty cell and a
// value that is no finite number read alike everywhere, and so do the rows that are extra fields.

import { ROLE, type Scalar, type Table } from "@/api/types";
import { asFinite } from "@/lib/format";

/** A column's index; -1 when the table has none of that name, or no name is given. */
export const col = (t: Table, name: string | null) => (name === null ? -1 : t.columns.indexOf(name));

/** A cell as text; "" for an empty one. */
export const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));

/** A row's number in a column; null when the table has no such column or the cell is no finite number. */
export const num = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? null : asFinite(r[col(t, name)]));

/** A row's text in a column; "" when the table has no such column or the cell is empty. */
export const str = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? "" : text(r[col(t, name)]));

/** Whether a row is an extra field (role "aux"): measured and drawn, but kept out of the means and tests. */
export const isAux = (t: Table, r: Scalar[]) => {
  const i = col(t, "role");
  return i >= 0 && r[i] === ROLE.aux;
};

/**
 * A per-sample table's primary samples: a stack kept out of the means and tests (an extra field, role "aux") never
 * feeds a check of counting or projection either. A table with no role column is kept whole.
 */
export function primaryOnly(table: Table): Table {
  const ri = col(table, "role");
  return ri < 0 ? table : { ...table, rows: table.rows.filter((r) => r[ri] !== ROLE.aux) };
}
