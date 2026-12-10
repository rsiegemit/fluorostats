import { describe, expect, it } from "vitest";
import type { Run, Table } from "@/api/types";
import { runSize } from "./RunIndex";

const run = (config: Record<string, unknown>) => ({ config }) as unknown as Run;
const table = (columns: string[], rows: string[][]): Table => ({ columns, rows, total_rows: rows.length, truncated: false }) as unknown as Table;

describe("the run's size in its header", () => {
  const folder = run({ tool: "quant3d", condition_from: "parent", files_read: { files: ["/d/2D images/a.tif", "/d/Both/b.tif", "/d/Stacks/c.tif"] } });

  it("counts the conditions, and says which measured nothing", () => {
    expect(runSize(folder)).toBe("three conditions");
    expect(runSize(folder, table(["file", "condition"], [["b.tif", "Both"], ["c.tif", "Stacks"]]))).toBe("three conditions, one with nothing measured");
    expect(runSize(folder, table(["file", "condition"], [["a.tif", "2D images"], ["b.tif", "Both"], ["c.tif", "Stacks"]]))).toBe("three conditions");
    expect(runSize(folder, table(["file"], [["a.tif"]]))).toBe("three conditions");
    expect(runSize(null)).toBeNull();
  });
});
