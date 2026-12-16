import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { orientContrasts, parseContrasts, type StripGroup } from "./summaryModel";
import { orientTable, typeColumns } from "./tableModel";
import { cellText } from "./columnNames";
import { captionLine } from "./board/findings";

// A run whose comparisons file wrote each pair control first ("Control" against "Treated", δ −1):
// the board and the Tables tab both turn it round to treated against control, so δ has one sign on both.
const written: Table = {
  columns: ["metric", "group_a", "group_b", "n_a", "n_b", "U", "p", "q", "cliffs_delta"],
  rows: [
    ["area_fraction", "Control", "Treated", 3, 4, 12, 0.03, 0.03, -1],
    ["n_objects", "Treated", "Control", 4, 3, 2.5, 0.2, 0.2, 0.58],
  ],
  truncated: false,
};
const order = ["Control", "Treated"];

const group = (name: string, series: number, values: number[]): StripGroup => ({
  name,
  series,
  points: values.map((value, i) => ({ label: `${name} ${i}`, value, aux: false })),
  mean: values.reduce((a, v) => a + v, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});

describe("Cliff's δ on a run that wrote a pair the other way round", () => {
  it("has the same sign and the same U on the board and in Tables", () => {
    const board = orientContrasts(parseContrasts(written), order, "Control");
    const tables = orientTable(written, order, "Control");
    expect(tables.swapped).toBe(1);
    const columns = typeColumns(tables.table);
    const at = (r: number, name: string) => cellText(tables.table.rows[r]![tables.table.columns.indexOf(name)], columns[tables.table.columns.indexOf(name)]!, null);
    for (const [r, t] of board.entries()) {
      expect([at(r, "group_a"), at(r, "group_b")]).toEqual([t.a, t.b]);
      expect(Number(tables.table.rows[r]![tables.table.columns.indexOf("cliffs_delta")])).toBe(t.delta);
      expect(at(r, "U")).toBe(String(t.u));
    }
    expect(board[0]).toMatchObject({ a: "Treated", b: "Control", delta: 1, u: 0 }); // U: the smaller of 12 and 3 × 4 − 12
    expect(at(0, "cliffs_delta")).toBe("+1.00");
    // the panel's caption reads the same pair the same way
    const caption = captionLine(board.slice(0, 1), [group("Control", 6, [1, 2, 3]), group("Treated", 0, [7, 8, 9, 10])]);
    expect(caption).toBe("Treated vs Control · δ +1.00 · U 0 · q = 0.03 · means ×4.25");
  });
});
