// The folder above a dataset is read for conditions level by level: a library of datasets is told from its first level, and
// its datasets' own conditions are never listed (opening a stack of one dataset listed a whole library root, every level).
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing } from "@/api/types";

const entry = (dir: string, name: string, kind: Entry["kind"]): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const files = vi.fn<(path: string) => Promise<Listing>>();
vi.mock("@/api/client", () => ({ api: { files: (p: string) => files(p) } }));

const { listTree } = await import("./fillFromFolder");
const { conditionsAbove, notConditions } = await import("./useConditionsAbove");

describe("the folder above a dataset", () => {
  it("is read no deeper than its first level when that level shows a library of datasets", async () => {
    // /lib holds three datasets, each with its conditions one level further down
    const listing = (path: string): Listing => {
      if (path === "/lib") return { path, parent: null, entries: ["A", "B", "C"].map((n) => entry("/lib", n, "folder")) };
      if (path.split("/").length === 3) return { path, parent: "/lib", entries: ["Ctrl", "Drug"].map((n) => entry(path, n, "folder")) };
      return { path, parent: null, entries: [entry(path, "s1.tif", "volume")] };
    };
    files.mockImplementation(async (p) => listing(p));
    const tree = await listTree("/lib", notConditions);
    expect(files.mock.calls.map(([p]) => p)).toEqual(["/lib", "/lib/A", "/lib/B", "/lib/C"]);
    expect(conditionsAbove("/lib/A", tree, true)).toBe(false);
  });

  it("is read whole when its first level holds stacks, and found to be the experiment", async () => {
    files.mockReset();
    const listing = (path: string): Listing =>
      path === "/exp" ? { path, parent: null, entries: ["Ctrl", "Drug"].map((n) => entry("/exp", n, "folder")) } : { path, parent: "/exp", entries: [entry(path, "s1.tif", "volume"), entry(path, "s2.tif", "volume")] };
    files.mockImplementation(async (p) => listing(p));
    const tree = await listTree("/exp", notConditions);
    expect(tree.truncated).toBe(false);
    expect(conditionsAbove("/exp/Ctrl", tree, true)).toBe(true);
  });
});
