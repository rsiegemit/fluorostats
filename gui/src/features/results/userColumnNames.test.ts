// A user's own column names are shown as written: never renamed by a dictionary entry meant for one command's output
// (r14 paper G1), never changed by a capital at the start of a sentence (r14 paper G2).

import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { upperFirst } from "@/lib/format";
import { humanise, metricInfo } from "@/lib/metrics";
import { jobLabel, shownLabels } from "@/features/commands/commandModel";
import { pickerLabels } from "./columnNames";
import { numeratorFirst, typeColumns } from "./tableModel";
import { columnLabel } from "@/lib/columnLabel";

const table = (columns: string[], row: (string | number)[]): Table => ({ columns, rows: [row, row], truncated: false });
const labels = (t: Table) => numeratorFirst(typeColumns(t)).map((c) => c.label ?? columnLabel(c.name, null));

describe("a user's columns named a and b", () => {
  it("keep their own names in a table, a picker and a run's name", () => {
    expect(labels(table(["a", "b", "group"], [1, 2, "x"]))).toEqual(["A", "B", "Condition"]);
    expect(pickerLabels(["a", "b", "method_a"], null)).toEqual({});
    const shown = shownLabels(["method_a", "reference"], pickerLabels(["method_a", "reference"], null));
    expect(jobLabel({ id: "agreement", title: "Agree with another measure" }, "/d/t.csv", null, { method_a: "method_a", method_b: "reference" }, shown)).toBe("Agree with another measure: Method a and Reference");
  });

  it("are the two methods only in an agreement table's own columns", () => {
    expect(labels(table(["subset", "a", "b", "mean", "difference"], ["All samples", 1, 2, 1.5, -1]))).toEqual(["Samples", "First method", "Second method", "Mean", "Difference (first − second)"]);
    expect(labels(table(["subset", "method_a", "method_b", "n", "bias"], ["All samples", "x", "y", 3, 0.1])).slice(1, 3)).toEqual(["First method", "Second method"]);
    expect(labels(table(["subset", "method_a", "method_b", "n", "ratio"], ["All samples", "x", "y", 3, 1.1])).slice(1, 3)).toEqual(["First method", "Second method"]);
  });
});

describe("a column name at the start of a sentence", () => {
  it("never capitalises a Greek letter or a symbol", () => {
    expect(upperFirst("β-method (µm)")).toBe("β-method (µm)");
    expect(upperFirst("µm per cell")).toBe("µm per cell");
    expect(upperFirst("ßeta")).toBe("ßeta");
    expect(upperFirst("2nd method")).toBe("2nd method");
    expect(upperFirst("area")).toBe("Area");
    expect(upperFirst("émission")).toBe("Émission");
    expect(humanise("β_method")).toBe("β method");
    expect(metricInfo("β-method (µm)").label).toBe("β-method (µm)");
    expect(shownLabels(["β-method (µm)", "α"], {})).toEqual({ "β-method (µm)": "β-method (µm)", α: "α" });
  });
});
