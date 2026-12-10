import { describe, expect, it } from "vitest";
import { runSize } from "./RunIndex";

describe("a run's size in its header", () => {
  it("counts a folder run's conditions and stacks from its per-sample table, not from where linked files point", () => {
    // four conditions read through links whose targets all lie in one folder
    const config = { condition_from: "parent", files_read: { files: ["/real/immuno/a.oib", "/real/immuno/b.oib", "/real/immuno/c.oib", "/real/immuno/d.oib", "/real/immuno/e.oib"] } };
    const table = { columns: ["file", "condition"], rows: [["a", "Gel top"], ["b", "Gel middle"], ["c", "Hybrid top"], ["d", "Hybrid middle"], ["e", "Hybrid middle"]], truncated: false };
    expect(runSize(config)).toBe("one condition");
    expect(runSize(config, table, "condition")).toBe("5 stacks in four conditions");
  });

  it("says the stacks measured, not the stacks found, for a run that could not read one", () => {
    const config = { files_read: { files: ["/d/A/1.oib", "/d/A/2.oib", "/d/B/3.oib"] } };
    const table = { columns: ["file", "condition"], rows: [["1", "A"], ["3", "B"]], truncated: false };
    expect(runSize(config, table, "condition")).toBe("2 stacks in two conditions");
    expect(runSize(config, { ...table, rows: [["1", "A"]] }, "condition")).toBe("1 stack in one condition");
  });

  it("keeps a manifest's own stacks, and names none when the record has no conditions", () => {
    const config = { manifest: { groups: [{ name: "A", stacks: [{ label: "a1", path: "/d/a1.tif" }] }] } };
    expect(runSize(config)).toBe("1 stack in one condition");
    expect(runSize(null)).toBeNull();
  });
});
