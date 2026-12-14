import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { tableContext } from "./commandModel";

const table: Table = {
  columns: ["condition", "area_fraction", "total_length_um"],
  rows: [["A", 0.1, 4], ["A", 0.2, 5], ["B", 0.3, 6]],
  truncated: false,
};

describe("the measures a table offers", () => {
  it("leave out those a mixed-unit run left out, as its board does (r21 N2)", () => {
    expect(tableContext(table, "condition").numeric).toEqual(["area_fraction", "total_length_um"]);
    expect(tableContext(table, "condition", ["total_length_um"]).numeric).toEqual(["area_fraction"]);
  });
});
