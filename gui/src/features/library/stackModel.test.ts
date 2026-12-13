import type { Entry, EntryKind } from "@/api/types";
import { contentsText, positionText, recentFolders, shortNames, siblingFolders, stacksText, stepStack } from "./stackModel";
import { folderStacks } from "@/lib/stacks";

const entry = (name: string, kind: EntryKind = "volume"): Entry => ({ name, path: `/d/${name}`, kind, size: 1, modified: 0, format: null, reader_missing: null });

describe("folderStacks", () => {
  it("keeps only stacks, puts the blank first and orders the rest naturally", () => {
    const got = folderStacks([entry("dextran 10.oib"), entry("notes.csv", "other"), entry("dextran 2.oib"), entry("control.oib"), entry("sub", "folder")]);
    expect(got.map((e) => e.name)).toEqual(["control.oib", "dextran 2.oib", "dextran 10.oib"]);
  });
});

describe("siblingFolders", () => {
  it("lists the other folders in natural order", () => {
    const got = siblingFolders([entry("Agar 1.5%", "folder"), entry("Agar 0.5%", "folder"), entry("x.oib"), entry("Glass", "folder")], "/d/Agar 1.5%");
    expect(got.map((e) => e.name)).toEqual(["Agar 0.5%", "Glass"]);
  });
});

describe("shortNames", () => {
  it("drops the words every name starts with", () => {
    expect(shortNames(["day5_well_B2", "day5_well_C1"])).toEqual(["B2", "C1"]);
  });
  it("keeps whole names when nothing is shared or a name would vanish", () => {
    expect(shortNames(["control", "dextran 1"])).toEqual(["control", "dextran 1"]);
    expect(shortNames(["dextran", "dextran 2"])).toEqual(["dextran", "dextran 2"]);
    expect(shortNames(["a b"])).toEqual(["a b"]);
    // bare numbers read like page numbers: the whole names stay
    expect(shortNames(["dextran 1", "dextran 1_2", "dextran 2"])).toEqual(["dextran 1", "dextran 1_2", "dextran 2"]);
  });
});

describe("stepStack", () => {
  const paths = ["/a", "/b", "/c"];
  it("steps forward and back and stops at either end", () => {
    expect(stepStack(paths, "/b", 1)).toBe("/c");
    expect(stepStack(paths, "/b", -1)).toBe("/a");
    expect(stepStack(paths, "/c", 1)).toBeNull();
    expect(stepStack(paths, "/a", -1)).toBeNull();
  });
  it("starts at an end when the open stack is not in the list", () => {
    expect(stepStack(paths, null, 1)).toBe("/a");
    expect(stepStack(paths, "/x", -1)).toBe("/c");
    expect(stepStack([], "/a", 1)).toBeNull();
  });
});

describe("positionText", () => {
  it("counts the place as a viewer does, and says nothing for the only stack", () => {
    expect(positionText(1, 5)).toBe("2 of 5");
    expect(positionText(11, 15)).toBe("12 of 15");
    expect(positionText(0, 1)).toBe("");
  });
  it("counts stacks", () => {
    expect(stacksText(1)).toBe("one stack");
    expect(stacksText(6)).toBe("6 stacks");
  });
  it("says what a folder holds", () => {
    expect(contentsText([entry("a.oib"), entry("b.oib")])).toBe("2 stacks");
    expect(contentsText([entry("X", "folder"), entry("Y", "folder"), entry("n.csv", "other")])).toBe("2 folders");
    expect(contentsText([entry("X", "folder"), entry("a.oib")])).toBe("one folder and one stack");
    expect(contentsText([entry("n.csv", "other")])).toBe("Results");
    expect(contentsText([entry("notes.txt", "other")])).toBe("no stacks");
  });
  it("counts the blanks apart from the stacks, as the rail lists them", () => {
    const named = [...Array.from({ length: 26 }, (_, i) => entry(`s${i}.oib`)), ...Array.from({ length: 6 }, (_, i) => entry(`no fluo ${i}.oib`))];
    expect(contentsText(named)).toBe("26 stacks and 6 blanks");
    expect(contentsText([entry("a.oib"), entry("blank.tif")])).toBe("one stack and one blank");
    expect(contentsText([entry("X", "folder"), entry("a.oib"), entry("blank.tif")])).toBe("one folder, one stack and one blank");
  });
  it("calls a folder of a run's tables and records Results, never 'no stacks'", () => {
    expect(contentsText([entry("per_stack.csv", "other"), entry("fig.png", "image")])).toBe("Results");
    expect(contentsText([entry("run_config.json", "run")])).toBe("Results");
  });
});

describe("recentFolders", () => {
  it("groups recent stacks by folder, newest folder first", () => {
    const got = recentFolders(["/e/A/a1.oib", "/e/B/b1.oib", "/e/A/a2.oib"]);
    expect(got).toEqual([
      { path: "/e/A", name: "A", stacks: ["/e/A/a1.oib", "/e/A/a2.oib"] },
      { path: "/e/B", name: "B", stacks: ["/e/B/b1.oib"] },
    ]);
  });
});
