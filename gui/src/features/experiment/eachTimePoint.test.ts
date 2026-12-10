import { describe, expect, it } from "vitest";
import { buildManifest, loadManifest } from "./manifest";
import { eachTimePoint, makeStack, stackLabel, type Draft } from "./model";
import { catalogEntry } from "@/test/catalog";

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
    expect(c.stacks.map((st) => stackLabel(c, st))).toEqual(["A s1 t1", "A s1 t2", "A s1 t3", "A s2"]);
    // already split: as it is
    expect(eachTimePoint(d, { "/d/A/s1.tif": 3 }).conditions[0]!.stacks).toHaveLength(4);
  });

  it("writes each stack's time point into the manifest, and reads it back", () => {
    const d = eachTimePoint(draft(), { "/d/A/s1.tif": 2 });
    const m = buildManifest({ kind: "depth", analysis: depth, draft: d, settings: {}, title: "t", colors: ["#000000"] });
    expect(m.groups[0]!.stacks.map((st) => st.time_point)).toEqual([0, 1, undefined]);
    const back = loadManifest(m, "/d", "depth", depth).draft.conditions[0]!.stacks;
    expect(back.map((st) => st.timePoint)).toEqual([0, 1, undefined]);
  });
});
