import type { Table } from "@/api/types";
import { conditionRows, formatCell, formatNumber, nextSort, sortRows, typeColumns } from "./tableModel";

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
