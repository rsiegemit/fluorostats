// A folder holding the planes of several stacks is a folder of stacks, as a condition folder is: the fill makes it a condition
// holding the folder itself, which the run reads as each of its stacks; one holding a single stack is a stack (`Entry.stacks`).
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing } from "@/api/types";

const D = "/d/Planes";
const entry = (dir: string, name: string, kind: Entry["kind"], stacks = 1): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null, stacks });
const files = vi.fn<(path: string) => Promise<Listing>>();
vi.mock("@/api/client", () => ({ api: { files: (p: string) => files(p), table: () => Promise.reject(new Error("no")), meta: () => Promise.reject(new Error("no")) } }));

const { fillFromFolder } = await import("./fillFromFolder");

describe("a folder of the planes of several stacks", () => {
  it("is a condition of its own, never listed plane by plane, and its single input is the folder", async () => {
    const top: Listing = { path: D, parent: null, entries: [entry(D, "Control", "volume", 3), entry(D, "Drug A", "volume", 2)] };
    files.mockImplementation(async (p) => (p === D ? top : Promise.reject(new Error(`${p} is a folder of planes: never listed`))));
    const out = await fillFromFolder(D);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.map((s) => s.path)])).toEqual([
      ["Control", [`${D}/Control`]],
      ["Drug A", [`${D}/Drug A`]],
    ]);
    expect(files).toHaveBeenCalledTimes(1);
  });

  it("is a stack when it holds one stack's planes, and a condition when it holds several, among others", async () => {
    const top: Listing = { path: D, parent: null, entries: [entry(D, "Gel", "folder"), entry(D, "Session", "volume", 4)] };
    const gel: Listing = { path: `${D}/Gel`, parent: D, entries: [entry(`${D}/Gel`, "s1", "volume"), entry(`${D}/Gel`, "s2", "volume")] };
    files.mockImplementation(async (p) => (p === D ? top : gel));
    const out = await fillFromFolder(D);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.map((s) => s.path)])).toEqual([
      ["Gel", [`${D}/Gel/s1`, `${D}/Gel/s2`]],
      ["Session", [`${D}/Session`]],
    ]);
  });
});
