import { describe, expect, it } from "vitest";
import type { Draft } from "./model";
import { readableDraft, unreadableProblems } from "./unreadable";

const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
const draft: Draft = {
  folder: "/d",
  control: null,
  conditions: [
    { id: "a", name: "Mixed", color: 0, blanks: [], stacks: [stack("s1", "/d/Mixed/s1.tif"), stack("s2", "/d/Mixed/zero.tif"), stack("s3", "/d/Mixed/text.tif")] },
    { id: "b", name: "Clean", color: 1, blanks: [], stacks: [stack("s4", "/d/Clean/c1.tif"), stack("s5", "/d/Clean/cut.tif")] },
  ],
};
const reasons = new Map([
  ["/d/Mixed/zero.tif", "the file is empty (0 bytes)"],
  ["/d/Mixed/text.tif", "not a TIFF file (it has no TIFF header)"],
  ["/d/Clean/cut.tif", "the file is truncated or damaged"],
]);

describe("unreadable stacks", () => {
  it("are one problem per condition, naming each file and why, pinned to its tiles", () => {
    const [mixed, clean] = unreadableProblems(draft, reasons);
    expect(mixed).toMatchObject({ conditionId: "a", conditionIds: ["a"], stackIds: ["s2", "s3"], unreadable: true, blank: false });
    expect(mixed!.text).toBe("2 files cannot be read: zero.tif (the file is empty, 0 bytes) and text.tif (not a TIFF file, it has no TIFF header). Leave them out to run the rest.");
    expect(clean!.text).toBe("cut.tif cannot be read: the file is truncated or damaged. Leave it out to run the rest.");
  });

  it("are none when every stack reads", () => {
    expect(unreadableProblems(draft, new Map())).toEqual([]);
  });

  it("are left out of the count: the draft as the run would read it", () => {
    const kept = readableDraft(draft, reasons);
    expect(kept.conditions.map((c) => c.stacks.map((s) => s.id))).toEqual([["s1"], ["s4"]]);
    expect(readableDraft(draft, new Map())).toBe(draft);
  });
});
