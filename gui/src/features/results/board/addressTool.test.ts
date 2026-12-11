import { describe, expect, it } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { toolFromAddress } from "./useBoard";

const m = (column: string) => ({ column }) as MetricSpec;
const shown = [m("count"), m("area"), m("lambda")];
const tested = (c: string) => c !== "count";

describe("a tool asked for in the board's address (?tool=, from the palette)", () => {
  it("opens Compare or Plan on the first measure shown that the run tested", () => {
    expect(toolFromAddress("compare", shown, tested)).toEqual({ open: { column: "area", tool: "compare" }, figure: null });
    expect(toolFromAddress("plan", shown, tested)).toEqual({ open: { column: "area", tool: "plan" }, figure: null });
  });

  it("makes a figure of that measure", () => {
    expect(toolFromAddress("figure", shown, tested)).toEqual({ open: null, figure: "area" });
  });

  it("takes the first measure shown when the run tested none, and nothing on a board with none or an unknown tool", () => {
    expect(toolFromAddress("plan", shown, () => false).open).toEqual({ column: "count", tool: "plan" });
    expect(toolFromAddress("plan", [], tested)).toEqual({ open: null, figure: null });
    expect(toolFromAddress("sweep", shown, tested)).toEqual({ open: null, figure: null });
    expect(toolFromAddress(null, shown, tested)).toEqual({ open: null, figure: null });
  });
});
