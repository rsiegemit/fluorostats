// A folder whose sample sheet names every stack's condition is filled from the sheet; a flat folder offers no folders.
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing, Table } from "@/api/types";

const D = "/d/Plate";
const e = (name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${D}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const files = vi.fn<(path: string) => Promise<Listing>>();
const table = vi.fn<(path: string) => Promise<Table>>();
vi.mock("@/api/client", () => ({ api: { files: (p: string) => files(p), table: (p: string) => table(p), meta: () => Promise.reject(new Error("no")) } }));

const { fillFromFolder } = await import("./fillFromFolder");
const { fillChoices } = await import("./fillOptions");

const names = ["a01.tif", "a02.tif", "b01.tif", "b02.tif"];
const sheet = (rows: unknown[][]): Table => ({ columns: ["File", "Group"], rows, truncated: false, total: rows.length }) as unknown as Table;

describe("a folder with a sample sheet", () => {
  it("is filled from the sheet when it names every stack, and offers its file names as the other way", async () => {
    files.mockResolvedValue({ path: D, parent: null, entries: [...names.map((n) => e(n)), e("samples.csv", "other")] });
    table.mockResolvedValue(sheet([["a01.tif", "Ünïcode A"], ["a02.tif", "Ünïcode A"], ["b01.tif", "1 %"], ["b02.tif", "1 %"]]));
    const out = await fillFromFolder(D);
    expect(out.nested).toBe("sheet");
    expect(out.folders).toBe(false);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.length])).toEqual([
      ["1 %", 2],
      ["Ünïcode A", 2],
    ]);
    const choices = fillChoices({ folder: D, mode: out.nested!, sheet: out.sheet!, folders: out.folders! });
    expect(choices).toEqual([{ mode: "split", label: "Fill by the file names instead" }]);
    // asked for the file names, the sheet is not used again
    expect((await fillFromFolder(D, "split")).nested).toBeUndefined();
  });

  it("is only offered when it leaves a stack unnamed, and a flat folder never offers folders", async () => {
    files.mockResolvedValue({ path: D, parent: null, entries: [...names.map((n) => e(n)), e("samples.csv", "other")] });
    table.mockResolvedValue(sheet([["a01.tif", "A"], ["a02.tif", "A"], ["b01.tif", "B"]]));
    const out = await fillFromFolder(D);
    expect(out.nested).toBeUndefined();
    expect(out.sheet).toBe("samples.csv");
    expect(fillChoices({ folder: D, mode: "split", sheet: out.sheet!, folders: out.folders! })).toEqual([{ mode: "sheet", label: "Fill from the sample sheet samples.csv" }]);
    expect(fillChoices({ folder: D, mode: "split", folders: false })).toEqual([]);
  });
});
