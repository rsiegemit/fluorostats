import { describe, expect, it } from "vitest";
import { buildManifest, loadManifest } from "./manifest";
import { eachTimePoint, makeStack, sharedStems, stackLabel, timeAsCondition } from "./model";
import { catalogEntry } from "@/test/catalog";
import type { Draft } from "./draft";

const depth = { ...catalogEntry("depth"), manifest_fields: ["title", "groups"], group_fields: ["name", "stacks"] };

const draft = (): Draft => ({
  conditions: [{ id: "c1", name: "A", color: 0, blanks: [], stacks: [makeStack("/d/A/s1.tif"), makeStack("/d/A/s2.tif")] }],
  folder: "/d",
  control: null,
});

describe("each time point of a time-lapse as a sample", () => {
  it("splits a time-lapse stack into one stack per time point, each labelled with it", () => {
    const d = eachTimePoint(draft(), { "/d/A/s1.tif": 3 });
    const c = d.conditions[0]!;
    expect(c.stacks.map((st) => [st.path, st.timePoint])).toEqual([
      ["/d/A/s1.tif", 0],
      ["/d/A/s1.tif", 1],
      ["/d/A/s1.tif", 2],
      ["/d/A/s2.tif", undefined],
    ]);
    expect(c.stacks.map((st) => stackLabel(c, st, sharedStems(d)))).toEqual(["s1 t1", "s1 t2", "s1 t3", "s2"]);
    // already split: as it is
    expect(eachTimePoint(d, { "/d/A/s1.tif": 3 }).conditions[0]!.stacks).toHaveLength(4);
  });

  it("makes time the condition: a condition per time point, each file one sample in each", () => {
    const d = timeAsCondition({ ...draft(), control: "c1" }, { "/d/A/s1.tif": 2, "/d/A/s2.tif": 2 });
    expect(d.conditions.map((c) => c.name)).toEqual(["t1", "t2"]);
    expect(d.conditions.map((c) => c.stacks.map((st) => [st.label, st.timePoint]))).toEqual([
      [["s1", 0], ["s2", 0]],
      [["s1", 1], ["s2", 1]],
    ]);
    expect(d.control).toBeNull(); // the control's stacks all moved
    // several conditions of time-lapses keep their name before the time; stacks that are no time-lapse stay
    const two: Draft = { ...draft(), conditions: [...draft().conditions, { id: "c2", name: "B", color: 1, blanks: [], stacks: [makeStack("/d/B/b1.tif"), makeStack("/d/B/one.tif")] }] };
    const split = timeAsCondition(two, { "/d/A/s1.tif": 2, "/d/B/b1.tif": 2 });
    expect(split.conditions.map((c) => c.name)).toEqual(["A", "A t1", "A t2", "B", "B t1", "B t2"]);
    expect(split.conditions.find((c) => c.name === "B")!.stacks.map((st) => st.path)).toEqual(["/d/B/one.tif"]);
  });

  it("writes each stack's time point into the manifest, and reads it back", () => {
    const d = eachTimePoint(draft(), { "/d/A/s1.tif": 2 });
    const m = buildManifest({ kind: "depth", analysis: depth, draft: d, settings: {}, title: "t", colors: ["#000000"] });
    expect(m.groups[0]!.stacks.map((st) => st.time_point)).toEqual([0, 1, undefined]);
    const back = loadManifest(m, "/d", "depth", depth).draft.conditions[0]!.stacks;
    expect(back.map((st) => st.timePoint)).toEqual([0, 1, undefined]);
  });
});
