import { describe, expect, it } from "vitest";
import { runSize } from "./RunIndex";

describe("a run's size in its header", () => {
  it("counts a folder run's conditions and stacks from its per-sample table, not from where linked files point", () => {
    // four conditions read through links whose targets all lie in one folder
    const config = { condition_from: "parent", files_read: { files: ["/real/immuno/a.oib", "/real/immuno/b.oib", "/real/immuno/c.oib", "/real/immuno/d.oib", "/real/immuno/e.oib"] } };
    const table = { columns: ["file", "condition"], rows: [["a", "Gel top"], ["b", "Gel middle"], ["c", "Hybrid top"], ["d", "Hybrid middle"], ["e", "Hybrid middle"]], truncated: false };
    // before its table is read, the files its record lists still give the stack count (carry-over: a folder run's rail had none)
    expect(runSize(config)).toBe("5 stacks in one condition");
    expect(runSize(config, table, "condition")).toBe("5 stacks in four conditions");
  });

  it("counts every row of a table too long to read whole, and claims no condition measured nothing from its first rows", () => {
    const config = { files_read: { files: ["/d/A/1.tif", "/d/B/2.tif", "/d/C/3.tif"] } };
    const first = { columns: ["file", "condition"], rows: [["1", "A"]], truncated: true, total: 1500 };
    expect(runSize(config, first, "condition")).toBe("1500 stacks in three conditions");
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

  it("says the conditions of the record that measured nothing", () => {
    const stack = (p: string) => ({ label: p, path: `/d/${p}.tif` });
    const config = { manifest: { groups: [{ name: "2D images", stacks: [stack("a")] }, { name: "Both", stacks: [stack("b")] }, { name: "Stacks", stacks: [stack("c")] }] } };
    const table = { columns: ["stack", "group"], rows: [["b", "Both"], ["c", "Stacks"]], truncated: false };
    expect(runSize(config, table, "group")).toBe("2 of 3 stacks measured, in three conditions, one with nothing measured");
    expect(runSize(config, { ...table, rows: [...table.rows, ["a", "2D images"]] }, "group")).toBe("3 stacks in three conditions");
  });
});
