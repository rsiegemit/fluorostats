import type { Table } from "@/api/types";
import { conditionRows, formatCell, formatNumber, measureRows, nextSort, sortRows, typeColumns, shortCorrection, shortFamily, liftedColumns, correctionsByFamily } from "./tableModel";

const table: Table = {
  columns: ["group", "n", "volume_fraction", "truncated", "empty"],
  rows: [
    ["Gel A", 3, 0.0306, "False", null],
    ["Gel B 1%", 10, null, "True", null],
    ["Gel B 0.5%", 2, 0.0000669, "false", null],
  ],
  truncated: false,
};

describe("typeColumns", () => {
  it("types columns from their non-empty cells", () => {
    const cols = typeColumns(table);
    expect(cols.map((c) => c.type)).toEqual(["text", "number", "number", "boolean", "number"]);
    expect(cols[1]!.integer).toBe(true);
    expect(cols[2]!.integer).toBe(false);
  });

  it("treats a mixed column as text", () => {
    const cols = typeColumns({ columns: ["x"], rows: [[1], ["a"]], truncated: false });
    expect(cols[0]!.type).toBe("text");
  });
});

describe("formatCell", () => {
  const [, n, frac, flag] = typeColumns(table);
  it("shows missing values as an em dash", () => {
    expect(formatCell(null, frac!)).toBe("—");
    expect(formatCell(undefined, frac!)).toBe("—");
    expect(formatCell("", frac!)).toBe("—");
    expect(formatCell(Number.NaN, frac!)).toBe("—");
  });

  it("keeps integers whole and small values readable", () => {
    // grouped from 10,000 up, as every other number
    expect(formatCell(1234, n!)).toBe("1234");
    expect(formatCell(12345, n!)).toBe("12,345");
    expect(formatCell(0.0306, frac!)).toBe("0.0306");
    expect(formatCell(0.0000669, frac!)).toBe("6.69×10⁻⁵");
  });

  it("writes booleans as Yes / No", () => {
    expect(formatCell("True", flag!)).toBe("Yes");
    expect(formatCell("false", flag!)).toBe("No");
    expect(formatCell(true, flag!)).toBe("Yes");
  });
});

describe("formatNumber", () => {
  it("gives three significant figures, keeping trailing zeros so a column's values line up, with the real minus", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(39.0004)).toBe("39.0");
    expect(formatNumber(48.1)).toBe("48.1");
    expect(formatNumber(123.456)).toBe("123");
    expect(formatNumber(12345.67)).toBe("12,346");
    expect(formatNumber(1.23456)).toBe("1.23");
    expect(formatNumber(0.012345)).toBe("0.0123");
    expect(formatNumber(-0.55556)).toBe("−0.556");
    expect(formatNumber(2.5e8)).toBe("2.50×10⁸");
    expect(formatNumber(-6.69e-5)).toBe("−6.69×10⁻⁵");
  });
});

describe("sorting", () => {
  it("sorts numbers numerically with missing values last both ways", () => {
    const asc = sortRows(table.rows, { column: 2, dir: "asc" }).map((r) => r[0]);
    expect(asc).toEqual(["Gel B 0.5%", "Gel A", "Gel B 1%"]);
    const desc = sortRows(table.rows, { column: 2, dir: "desc" }).map((r) => r[0]);
    expect(desc).toEqual(["Gel A", "Gel B 0.5%", "Gel B 1%"]);
  });

  it("sorts text naturally and is stable", () => {
    const rows = [["S10"], ["S2"], ["s1"], ["S2"]];
    expect(sortRows(rows, { column: 0, dir: "asc" }).map((r) => r[0])).toEqual(["s1", "S2", "S2", "S10"]);
    expect(sortRows(rows, null)).toEqual(rows);
    expect(sortRows(rows, null)).not.toBe(rows);
  });

  it("cycles ascending, descending, unsorted", () => {
    expect(nextSort(null, 2)).toEqual({ column: 2, dir: "asc" });
    expect(nextSort({ column: 2, dir: "asc" }, 2)).toEqual({ column: 2, dir: "desc" });
    expect(nextSort({ column: 2, dir: "desc" }, 2)).toBeNull();
    expect(nextSort({ column: 2, dir: "desc" }, 1)).toEqual({ column: 1, dir: "asc" });
  });
});

describe("a table's rows before the user sorts", () => {
  it("are in the run's condition order, then natural order, each condition's rows as the file has them", () => {
    const t: Table = { columns: ["condition", "v"], rows: [["Cond 1", 1], ["Cond 10", 2], ["Cond 2", 3], ["Ctrl", 4], ["Cond 1", 5]], truncated: false };
    expect(conditionRows(t, []).map((r) => r[1])).toEqual([1, 5, 3, 2, 4]);
    expect(conditionRows(t, ["Ctrl"]).map((r) => r[1])).toEqual([4, 1, 5, 3, 2]);
    expect(conditionRows({ columns: ["x"], rows: [["b"], ["a"]], truncated: false }, []).map((r) => r[0])).toEqual(["b", "a"]);
  });
});

describe("a table of tests in the board's order (r13 aes N14)", () => {
  const tests: Table = {
    columns: ["metric", "window", "group_a", "q"],
    rows: [
      ["live_coverage", "", "B", 0.2],
      ["auc", "full", "B", 0.5],
      ["viability", "", "B", 0.01],
      ["auc", "0_100um", "B", 0.3],
      ["dead", "", "B", 0.9],
      ["viability", "", "C", 0.02],
    ],
    truncated: false,
  };
  it("lists each measure's rows where the board shows its panel, one off the board after them", () => {
    const rows = measureRows(tests, tests.rows, ["viability", "auc_0_100um", "live_coverage", "auc_full"]);
    expect(rows.map((r) => `${r[0]} ${r[1]} ${r[2]}`)).toEqual(["viability  B", "viability  C", "auc 0_100um B", "live_coverage  B", "auc full B", "dead  B"]);
  });
  it("keeps a table with no measure column, or no board, as it is", () => {
    expect(measureRows(table, table.rows, ["volume_fraction"])).toEqual(table.rows);
    expect(measureRows(tests, tests.rows, [])).toEqual(tests.rows);
  });
});

describe("a correction and its family in a word, whole on hover (r13 aes A7)", () => {
  it("shortens the correction to its method and count", () => {
    expect(shortCorrection("Benjamini–Hochberg FDR across 3 measures")).toBe("BH, 3 measures");
    expect(shortCorrection("Benjamini–Hochberg across 6 tests (measure × condition pair)")).toBe("BH, 6 tests");
    expect(shortCorrection("Benjamini–Hochberg across 3 condition pairs")).toBe("BH, 3 condition pairs");
    expect(shortCorrection("none (single test; q = p)")).toBe("None, single test");
    expect(shortCorrection("none (alpha per metric)")).toBe("None");
    expect(shortCorrection("Holm")).toBe("Holm");
  });
  it("names a family by its first words", () => {
    expect(shortFamily("Main (corrected together)")).toBe("Main");
    expect(shortFamily("Switched on (tested separately)")).toBe("Switched on");
  });
});

// review r2 N11: the Comparisons table repeated each family's correction down 13 rows, in a column cut at the pane's edge
describe("a correction each family has once", () => {
  const BH7 = "Benjamini–Hochberg across 7 measures";
  const BH2 = "Benjamini–Hochberg across 2 measures";
  const comparisons = (rows: [string, string, string][]): Table => ({ columns: ["metric", "family", "correction"], rows, truncated: false });
  const families = comparisons([["area", "main", BH7], ["count", "main", BH7], ["share", "secondary", BH2]]);

  it("is lifted from its column to the caption, family by family", () => {
    expect(correctionsByFamily(typeColumns(families), families.rows)).toEqual(new Map([["main", BH7], ["secondary", BH2]]));
    expect(liftedColumns(typeColumns(families), families.rows).map((c) => c.name)).toEqual(["correction"]);
  });

  it("stays a column when a family has two corrections, or there is no family column to tell them by", () => {
    const mixed = comparisons([["area", "main", BH7], ["count", "main", BH2], ["share", "secondary", BH2]]);
    expect(correctionsByFamily(typeColumns(mixed), mixed.rows)).toBeNull();
    expect(liftedColumns(typeColumns(mixed), mixed.rows)).toEqual([]);
    const bare: Table = { columns: ["metric", "correction"], rows: [["area", BH7], ["share", BH2]], truncated: false };
    expect(liftedColumns(typeColumns(bare), bare.rows)).toEqual([]);
  });

  it("leaves one family's constant correction to the rule for any method column", () => {
    const one = comparisons([["area", "main", BH7], ["count", "main", BH7]]);
    expect(correctionsByFamily(typeColumns(one), one.rows)).toBeNull();
    expect(liftedColumns(typeColumns(one), one.rows).map((c) => c.name)).toEqual(["family", "correction"]);
  });
});
