import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "./model";
import { commonFolder, dataFolder, defaultSavePath, defaultTitle, isoDate, outputFolderName, shortSuffix } from "./naming";

const day = new Date(2026, 11, 8, 9, 5);

describe("naming", () => {
  it("dates and titles", () => {
    expect(isoDate(day)).toBe("2026-12-08");
    expect(defaultTitle("Dye penetration with depth", day)).toBe("Dye penetration with depth, 2026-12-08");
    expect(outputFolderName("depth", new Date(2026, 11, 8, 9, 5, 7), "k3f9")).toBe("FluoroStats depth 2026-12-08 090507 k3f9");
  });

  it("gives two runs started in the same minute different output folders", () => {
    const a = new Date(2026, 11, 8, 9, 5, 7);
    const b = new Date(2026, 11, 8, 9, 5, 41);
    expect(outputFolderName("depth", a, "aaaa")).not.toBe(outputFolderName("depth", b, "aaaa"));
    // Same second: the random suffix still separates them.
    expect(outputFolderName("depth", a)).not.toBe(outputFolderName("depth", a));
    expect(outputFolderName("depth", a)).toMatch(/^FluoroStats depth 2026-12-08 090507 [a-z0-9]{4}$/);
  });

  it("makes short suffixes from letters and digits", () => {
    expect(shortSuffix(() => 0)).toBe("aaaa");
    expect(shortSuffix(() => 0.999)).toBe("9999");
  });

  it("finds the common folder of stacks", () => {
    expect(commonFolder(["/d/A/1.oib", "/d/B/2.oib"])).toBe("/d");
    expect(commonFolder(["/d/A/1.oib"])).toBe("/d/A");
    expect(commonFolder(["/a/1.oib", "/b/2.oib"])).toBe("/");
    expect(commonFolder([])).toBeNull();
  });

  it("saves beside the data", () => {
    expect(defaultSavePath(emptyDraft(), null)).toBeNull();
    expect(defaultSavePath(emptyDraft(), "/root")).toBe("/root/fluorostats experiment.json");
    let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/A/1.oib", "/d/A/2.oib"] });
    expect(dataFolder(d)).toBe("/d/A");
    expect(defaultSavePath({ ...d, folder: "/d" }, "/root")).toBe("/d/fluorostats experiment.json");
  });
});
