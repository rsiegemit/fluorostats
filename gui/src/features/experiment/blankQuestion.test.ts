import { blankQuestion, conditionLine, conditionOf, questionLine, type RunStack } from "./blankQuestion";

const at = (path: string, from = "parent"): RunStack => ({ path, condition: conditionOf(path, from) });

describe("blankQuestion", () => {
  it("asks nothing when no file looks like a blank", () => {
    expect(blankQuestion([at("/d/A/s1.tif"), at("/d/B/s1.tif")])).toBeNull();
  });

  it("lists the files and says each condition's n either way, suggesting nothing for a Control condition's samples", () => {
    const q = blankQuestion([at("/d/Control/Control 1.tif"), at("/d/Control/Control 2.tif"), at("/d/Treated/t1.tif"), at("/d/Treated/blank.tif")])!;
    expect(q.files).toEqual(["/d/Control/Control 1.tif", "/d/Control/Control 2.tif", "/d/Treated/blank.tif"]);
    expect(q.conditions).toEqual([
      { condition: "Control", kept: 2, asBlanks: 0 },
      { condition: "Treated", kept: 2, asBlanks: 1 },
    ]);
    expect(q.conditions.map(conditionLine)).toEqual(["Control: 2 samples if kept, no samples if used as blanks", "Treated: 2 samples if kept, 1 sample if used as blanks"]);
    expect(q.suggestBlanks).toBeNull();
    expect(q.key).toBe(q.files.join("\n"));
  });

  it("suggests blanks for files alone in a folder named like a blank, saying why", () => {
    const q = blankQuestion([at("/d/Blanks/blank 1.tif"), at("/d/Blanks/no fluo.tif"), at("/d/A/s1.tif")])!;
    expect(q.suggestBlanks).toBe("they are alone in a folder named like a blank (Blanks)");
    // a sample beside them in that folder: nothing suggested
    expect(blankQuestion([at("/d/Blanks/blank 1.tif"), at("/d/Blanks/s1.tif")])!.suggestBlanks).toBeNull();
    // a Control folder is a Control condition, not a folder of blanks
    expect(blankQuestion([at("/d/Control/Control 1.tif"), at("/d/Control/Control 2.tif"), at("/d/A/s1.tif")])!.suggestBlanks).toBeNull();
  });

  it("suggests blanks for a file named just control beside other stacks, not for a lone one", () => {
    expect(blankQuestion([at("/d/A/control.oib"), at("/d/A/s1.oib")])!.suggestBlanks).toBe("it is named just “control”, beside other stacks");
    expect(blankQuestion([at("/d/A/Control.ome.tif"), at("/d/A/s1.tif"), at("/d/B/control.tif"), at("/d/B/s1.tif")])!.suggestBlanks).toBe("they are named just “control”, beside other stacks");
    expect(blankQuestion([at("/d/A/control.oib")])!.suggestBlanks).toBeNull();
    expect(blankQuestion([at("/d/A/control 1.oib"), at("/d/A/s1.oib")])!.suggestBlanks).toBeNull();
  });

  it("groups files into conditions as the folder run will", () => {
    expect(conditionOf("/d/Gel/day 1/a.tif", "grandparent")).toBe("Gel");
    expect(conditionOf("/d/Gel/a.ome.tif", "filename")).toBe("a");
    expect(conditionOf("/d/Gel/a.tif", "parent")).toBe("Gel");
  });

  it("names the files in its first line, two at most", () => {
    expect(questionLine(["/d/A/control.oib"])).toBe("1 file looks like a blank (control.oib).");
    expect(questionLine(["/a/x 1.tif", "/a/x 2.tif"])).toBe("2 files look like blanks (x 1.tif, x 2.tif).");
    expect(questionLine(["/a/control.oib", "/a/blank.tif", "/b/no fluo.tif"])).toBe("3 files look like blanks (control.oib, blank.tif, …).");
  });
});
