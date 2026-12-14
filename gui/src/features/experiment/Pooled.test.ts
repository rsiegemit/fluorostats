import { keepApart, pooledText, type PooledCondition } from "./Pooled";
import type { Draft } from "./draft";
import { makeStack } from "./model";

const stacks = (...paths: string[]) => paths.map((p) => makeStack(p));
const draft = (): Draft =>
  ({
    folder: "/d",
    control: "c1",
    conditions: [
      { id: "c1", name: "day 1", color: "#111111", blanks: ["/d/blank.tif"], stacks: stacks("/d/Ctrl/day 1/a.tif", "/d/Drug A/day 1/a.tif") },
      { id: "c2", name: "day 7", color: "#222222", blanks: [], stacks: stacks("/d/Ctrl/day 7/a.tif") },
    ],
  }) as unknown as Draft;
const pooled: PooledCondition[] = [
  { condition: "day 1", folders: [{ name: "Ctrl/day 1", paths: ["/d/Ctrl/day 1/a.tif"] }, { name: "Drug A/day 1", paths: ["/d/Drug A/day 1/a.tif"] }] },
];

describe("a condition that pools same-named folders of different parents", () => {
  it("asks which of the two, naming the folders", () => {
    expect(pooledText(pooled)).toBe(
      "“day 1” holds the stacks of Ctrl/day 1 and Drug A/day 1: folders of one name under different folders, which a run compares as one condition. Merge them into one condition, or keep them apart?",
    );
  });

  it("kept apart is one condition per folder, the first in the place and id of the original, each with its stacks and blanks", () => {
    const out = keepApart(draft(), pooled);
    expect(out.conditions.map((c) => [c.name, c.stacks.map((s) => s.path), c.blanks])).toEqual([
      ["Ctrl/day 1", ["/d/Ctrl/day 1/a.tif"], ["/d/blank.tif"]],
      ["Drug A/day 1", ["/d/Drug A/day 1/a.tif"], ["/d/blank.tif"]],
      ["day 7", ["/d/Ctrl/day 7/a.tif"], []],
    ]);
    expect([out.conditions[0]!.id, out.conditions[2]!.id]).toEqual(["c1", "c2"]);
    expect(out.control).toBe("c1");
    expect(new Set(out.conditions.map((c) => c.id)).size).toBe(3);
  });
});
