// One choice of a condition's blanks: Explore and a fill both call `chooseBlanks`, and a fill reads the stacks whenever
// its blanks were not all imaged alike, so near but non-transitive slice counts (18, 20, 22) cannot make them differ
// by the order the blanks are listed in (r33 real-data: Explore's `sharedBlanks` against the run's blank choice).
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing } from "@/api/types";
import { sharedBlanks } from "@/features/analyze/blank";
import { chooseBlanks, differentlyImaged, nearSlices } from "@/lib/blankMatch";

const D = "/d/Gel";
const entry = (name: string): Entry => ({ name, path: `${D}/${name}`, kind: "volume", size: null, modified: 0, format: null, reader_missing: null });
const files = vi.fn<(path: string) => Promise<Listing>>();
const slicesOf = new Map<string, number>();
vi.mock("@/api/client", () => ({
  api: {
    files: (p: string) => files(p),
    table: () => Promise.reject(new Error("no")),
    meta: (p: string) => (slicesOf.has(p) ? Promise.resolve({ shape: [1, slicesOf.get(p), 64, 64] }) : Promise.reject(new Error("unread"))),
  },
}));

const { fillFromFolder } = await import("./fillFromFolder");

const at = (n: number) => ({ slices: n, yx: [64, 64] as const });
const PERMUTATIONS = [
  [18, 20, 22],
  [18, 22, 20],
  [20, 18, 22],
  [20, 22, 18],
  [22, 18, 20],
  [22, 20, 18],
];

describe("slice counts a few apart that are not all near one another", () => {
  it("are near pairwise only (18~20, 20~22, not 18~22)", () => {
    expect([nearSlices(18, 20), nearSlices(20, 22), nearSlices(18, 22)]).toEqual([true, true, false]);
  });

  it("make blanks 'differently imaged' whatever the order, where a test from the first blank said alike when 20 came first", () => {
    for (const order of PERMUTATIONS) expect(differentlyImaged(order.map(at))).toBe(true);
    expect(differentlyImaged([at(20), at(20)])).toBe(false);
    expect(differentlyImaged([])).toBe(false);
  });

  it("are chosen by one function, the same whichever order the blanks are listed in", () => {
    for (const order of PERMUTATIONS) {
      const blanks = order.map((n) => `/d/blank ${n}`);
      const imaging = new Map([["/d/s", at(18)], ...order.map((n) => [`/d/blank ${n}`, at(n)] as const)]);
      const chosen = chooseBlanks(["/d/s"], blanks, imaging);
      // imaged like an 18-slice stack: 18 and 20, not 22
      expect(chosen?.kept.map((k) => k.slices).sort()).toEqual([18, 20]);
      expect(chosen?.deep).toBe(false);
    }
    // nothing set aside, or a file not read: null, and every blank stays
    expect(chooseBlanks(["/d/s"], ["/d/a", "/d/b"], new Map([["/d/s", at(20)], ["/d/a", at(20)], ["/d/b", at(21)]]))).toBeNull();
    expect(chooseBlanks(["/d/s"], ["/d/a"], new Map([["/d/s", at(20)]]))).toBeNull();
  });
});

describe("Explore's blanks for a stack, and the run's for its condition", () => {
  it("agree for every order of blanks of 18, 20 and 22 slices beside stacks of 18", async () => {
    for (const order of PERMUTATIONS) {
      // lettered so that the names sort in this order: the first blank listed is the one the old test anchored on
      const names = ["Gel_1.tif", "Gel_2.tif", ...order.map((n, i) => `Gel no fluo ${"abc"[i]} ${n}st.tif`)];
      const top: Listing = { path: D, parent: null, entries: names.map(entry) };
      files.mockImplementation(async () => top);
      slicesOf.clear();
      for (const n of names) slicesOf.set(`${D}/${n}`, n.startsWith("Gel_") ? 18 : Number(/(\d+)st/.exec(n)![1]));

      const filled = await fillFromFolder(D);
      const condition = filled.draft.conditions[0]!;
      const stack = condition.stacks[0]!.path;
      const imaging = new Map([...slicesOf].map(([p, n]) => [p, at(n)] as const));
      const explore = sharedBlanks(top.entries, stack, imaging, { name: condition.name, stacks: condition.stacks.map((s) => s.path) });
      // the run's blanks, as the fill gave them
      expect(new Set(explore)).toEqual(new Set(condition.blanks));
      expect(condition.blanks.map((b) => /(\d+)st/.exec(b)![1]).sort()).toEqual(["18", "20"]);
    }
  });
});
