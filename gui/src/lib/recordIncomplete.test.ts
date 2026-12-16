import { describe, expect, it } from "vitest";
import { namesMissed } from "./record";

describe("a run's incomplete status", () => {
  it("names stacks the run finished without (failures, or those a rerun left out), never a run that stopped", () => {
    expect(namesMissed({ tool: "quant3d", status: "incomplete", failures: [{ condition: "B", file: "cut.tif", error: "truncated" }] })).toBe(true);
    expect(namesMissed({ tool: "domains", status: "incomplete", skipped: ["/d/B/b1.tif"] })).toBe(true);
    // the marker of a run still going, or stopped, holds its tool alone: its outputs may be missing
    expect(namesMissed({ tool: "depth", status: "incomplete" })).toBe(false);
    expect(namesMissed({ tool: "depth", status: "incomplete", failures: [], skipped: [] })).toBe(false);
  });
});
