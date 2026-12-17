import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "./model";
import { commonFolder, dataFolder, defaultSavePath, HEADER_NAME_CHARS, inCondition, folderSafe, isoDate, outputFolderName, runFolderName, shortSuffix, shownConditionNames, withoutCondition, withoutSharedWords } from "./naming";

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

  it("names the results folder as the run is, safe for any file system", () => {
    const at = new Date(2026, 11, 8, 9, 5, 7);
    expect(runFolderName("Gel set — Dye penetration", "depth", at, "k3f9")).toBe("Gel set — Dye penetration");
    expect(runFolderName("a/b: c?*", "depth", at, "k3f9")).toBe("a b c");
    expect(runFolderName(" .. ", "depth", at, "k3f9")).toBe("FluoroStats depth 2026-12-08 090507 k3f9");
    expect(runFolderName(null, "depth", at, "k3f9")).toBe("FluoroStats depth 2026-12-08 090507 k3f9");
    expect(folderSafe("x".repeat(300))).toHaveLength(100);
    expect(folderSafe("细胞 · 対照")).toBe("细胞 · 対照");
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

  it("saves among the app's runs, named after the dataset, never into the data (r13 ood H1)", () => {
    expect(defaultSavePath(emptyDraft(), null)).toBeNull();
    expect(defaultSavePath(emptyDraft(), "/work")).toBe("/work/fluorostats experiment.json");
    let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/A/1.oib", "/d/A/2.oib"] });
    expect(dataFolder(d)).toBe("/d/A");
    expect(defaultSavePath(d, "/work")).toBe("/work/A experiment.json");
    expect(defaultSavePath({ ...d, folder: "/home/me/Pictures" }, "/work")).toBe("/work/Pictures experiment.json");
  });
});

describe("withoutCondition", () => {
  it("drops the condition's name from a tile's caption, as the rail does", () => {
    expect(withoutCondition("Gel A day 1 (1)", "Gel A day 1")).toBe("1");
    // numbered alike whatever the brackets: "4h_1" and "12 h (1)" both read "1"
    expect(withoutCondition("12 h (1)", "12 h")).toBe(withoutCondition("4h_1", "4h"));
    expect(withoutCondition("Gel A [rep 2]", "Gel A")).toBe("rep 2");
    expect(withoutCondition("Gel A (1) (2)", "Gel A")).toBe("(1) (2)");
    expect(withoutCondition("gel a_2", "Gel A")).toBe("2");
    expect(withoutCondition("Sample A - 3", "Sample A")).toBe("3");
    expect(withoutCondition("样本 A（2）", "样本 A")).toBe("2");
    expect(withoutCondition("عينة 1", "عينة")).toBe("1");
  });
  it("leaves a name that only begins like the condition's, is just its name, or has none in front", () => {
    expect(withoutCondition("Gel A day 12 2", "Gel A day 1")).toBe("Gel A day 12 2");
    expect(withoutCondition("Gel A", "Gel A")).toBe("Gel A");
    expect(withoutCondition("Gel A --", "Gel A")).toBe("Gel A --");
    expect(withoutCondition("tube 3", "Gel A")).toBe("tube 3");
    expect(withoutCondition("tube 3", "  ")).toBe("tube 3");
  });
});

describe("shownConditionNames", () => {
  it("cuts long names that share their start so that no two look alike, and leaves short ones whole", () => {
    const start = "Primary human dermal fibroblasts passage 4 seeded on 5 percent gel cured at 405 nm then treated with";
    const shown = shownConditionNames([`${start} vehicle`, `${start} growth factor 10 ng per mL`, "Gel A"]);
    expect(new Set(shown).size).toBe(3);
    for (const name of shown.slice(0, 2)) expect(name.length).toBeLessThanOrEqual(16);
    expect(shown[2]).toBe("Gel A");
    expect(shownConditionNames(["对照组", "处理群", "مجموعة المعالجة"])).toEqual(["对照组", "处理群", "مجموعة المعالجة"]);
    // the nested folder every condition shares goes first; a plain shared word ("Day") stays
    expect(shownConditionNames(["_immuno_14D › Glass 1D", "_immuno_14D › Hollow 1D"])).toEqual(["Glass 1D", "Hollow 1D"]);
    expect(shownConditionNames(["Day 1", "Day 5"])).toEqual(["Day 1", "Day 5"]);
  });

  // r43 r1b M5: "Behandlung mit…" and "Tratamiento β…" were cut at 16 characters with room beside them for more
  it("keeps a name of up to the header's length whole there, and cuts it at the menu's shorter length", () => {
    const names = ["Behandlung mit Wirkstoff A", "Tratamiento β con factor"];
    expect(names.every((n) => n.length <= HEADER_NAME_CHARS)).toBe(true);
    expect(shownConditionNames(names, HEADER_NAME_CHARS)).toEqual(names);
    for (const name of shownConditionNames(names)) expect(name.length).toBeLessThanOrEqual(16);
    // longer than the header holds: cut, still apart
    const start = "Behandlung mit dem Wirkstoff in hoher Konzentration";
    const cut = shownConditionNames([`${start} 1`, `${start} 2`], HEADER_NAME_CHARS);
    expect(new Set(cut).size).toBe(2);
    for (const name of cut) expect(name.length).toBeLessThanOrEqual(HEADER_NAME_CHARS);
  });

  it("drops the leading words every caption shares, never leaving one empty", () => {
    expect(withoutSharedWords(["dextran 1", "dextran 2", "dextran 3 better"])).toEqual(["1", "2", "3 better"]);
    expect(withoutSharedWords(["dextran 1", "dextran 1_2"])).toEqual(["1", "1_2"]);
    expect(withoutSharedWords(["Gel_top1", "Gel_top2"])).toEqual(["top1", "top2"]);
    // never cut inside a word: each caption is its name whole, or the name from the start of one of its words
    // ("Dextra" is a file's whole name beside "Dextran deep (1)", not "Dextran" cut short) (r15 paper L18)
    const names = ["Dextra", "Dextran deep (1)", "Dextran deep (2)", "Dextranase 1", "Dextranase 2"];
    withoutSharedWords(names).forEach((shown, i) => expect(shown === names[i] || names[i]!.endsWith(` ${shown}`)).toBe(true));
    expect(withoutSharedWords(["Dextra", "Dextran deep (1)", "Dextran deep (2)"])).toEqual(["Dextra", "deep (1)", "deep (2)"]);
    // a name that is only the shared words stays whole (r15 paper L18)
    expect(withoutSharedWords(["sample", "sample 2"])).toEqual(["sample", "2"]);
    expect(withoutSharedWords(["a1", "a2"])).toEqual(["a1", "a2"]);
    expect(withoutSharedWords(["only one"])).toEqual(["only one"]);
  });

  it("drops the shared words of most captions when one, such as a blank, starts otherwise (r13 walk-1 tiles)", () => {
    expect(withoutSharedWords(["dextran 1", "dextran 2", "control"])).toEqual(["1", "2", "control"]);
    // never two alike after the cut
    expect(withoutSharedWords(["dextran control", "dextran 2", "control"])).toEqual(["dextran control", "dextran 2", "control"]);
    expect(withoutSharedWords(["a 1", "b 2", "c 3"])).toEqual(["a 1", "b 2", "c 3"]);
  });

  it("names a stack with its condition once, never twice", () => {
    expect(inCondition("Gelatin Dextran 1", "Gelatin")).toBe("Gelatin Dextran 1");
    expect(inCondition("1_2", "1")).toBe("1_2");
    expect(inCondition("dextran 1", "Alginate 1%")).toBe("Alginate 1% dextran 1");
    expect(inCondition("s1", "  ")).toBe("s1");
  });
});
