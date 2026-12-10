import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "./model";
import { commonFolder, dataFolder, defaultSavePath, isoDate, outputFolderName, shortSuffix, withoutCondition } from "./naming";

const day = new Date(2026, 11, 8, 9, 5);

describe("naming", () => {
  it("dates and titles", () => {
    expect(isoDate(day)).toBe("2026-12-08");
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

describe("withoutCondition", () => {
  it("drops the condition's name from a tile's caption, as the rail does", () => {
    expect(withoutCondition("GelMA 1 day (1)", "GelMA 1 day")).toBe("(1)");
    expect(withoutCondition("gelma_2", "GelMA")).toBe("2");
    expect(withoutCondition("Sample A - 3", "Sample A")).toBe("3");
    expect(withoutCondition("样本 A（2）", "样本 A")).toBe("（2）");
    expect(withoutCondition("عينة 1", "عينة")).toBe("1");
  });
  it("leaves a name that only begins like the condition's, is just its name, or has none in front", () => {
    expect(withoutCondition("GelMA 1 days 2", "GelMA 1 day")).toBe("GelMA 1 days 2");
    expect(withoutCondition("GelMA", "GelMA")).toBe("GelMA");
    expect(withoutCondition("GelMA --", "GelMA")).toBe("GelMA --");
    expect(withoutCondition("tube 3", "GelMA")).toBe("tube 3");
    expect(withoutCondition("tube 3", "  ")).toBe("tube 3");
  });
});
