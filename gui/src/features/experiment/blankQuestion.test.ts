import { basename, dirname } from "@/lib/format";
import { blankQuestion, conditionLine, questionLine, runStacks, type RunStack } from "./blankQuestion";

/** A file in the condition its folder names. */
const at = (path: string): RunStack => ({ path, condition: basename(dirname(path)) });

describe("blankQuestion", () => {
  it("asks nothing when no file looks like a blank", () => {
    expect(blankQuestion([at("/d/A/s1.tif"), at("/d/B/s1.tif")])).toBeNull();
  });

  it("lists the files and says each condition's n either way, suggesting nothing for samples named control", () => {
    const q = blankQuestion([at("/d/Vehicle/Control 1.tif"), at("/d/Vehicle/Control 2.tif"), at("/d/Treated/t1.tif"), at("/d/Treated/blank.tif")])!;
    expect(q.files).toEqual(["/d/Vehicle/Control 1.tif", "/d/Vehicle/Control 2.tif", "/d/Treated/blank.tif"]);
    expect(q.conditions).toEqual([
      { condition: "Vehicle", kept: 2, asBlanks: 0 },
      { condition: "Treated", kept: 2, asBlanks: 1 },
    ]);
    expect(q.conditions.map(conditionLine)).toEqual(["Vehicle: 2 samples if kept, no samples if used as blanks", "Treated: 2 samples if kept, 1 sample if used as blanks"]);
    expect(q.suggestBlanks).toBeNull();
    expect(q.key).toBe(q.files.join("\n"));
  });

  it("never asks about a control condition's own samples, by its name or as the experiment's control", () => {
    const named = [at("/d/Control/Control_1.tif"), at("/d/Control/Control_2.tif"), at("/d/KO/k1.tif")];
    expect(blankQuestion(named)).toBeNull();
    const chosen = [at("/d/Vehicle/control 1.tif"), at("/d/Vehicle/control 2.tif"), at("/d/KO/k1.tif")];
    expect(blankQuestion(chosen, true, "Vehicle")).toBeNull();
    expect(blankQuestion(chosen, true, null)!.files).toHaveLength(2);
    // a blank word still asks, in any condition
    expect(blankQuestion([at("/d/Control/blank.tif"), at("/d/Control/c1.tif")], true, "Control")!.files).toEqual(["/d/Control/blank.tif"]);
  });

  it("asks about a file named just control beside other stacks for an analysis without blanks too", () => {
    expect(blankQuestion([at("/d/Gel/control.oib"), at("/d/Gel/s1.oib")], false)!.files).toEqual(["/d/Gel/control.oib"]);
    expect(blankQuestion([at("/d/Gel/control 1.oib"), at("/d/Gel/s1.oib")], false)).toBeNull();
    expect(blankQuestion([at("/d/Gel/control.oib")], false)).toBeNull();
  });

  it("suggests blanks for files alone in a folder named like a blank, saying why", () => {
    const q = blankQuestion([at("/d/Blanks/blank 1.tif"), at("/d/Blanks/no fluo.tif"), at("/d/A/s1.tif")])!;
    expect(q.suggestBlanks).toBe("they are alone in a folder named like a blank (Blanks)");
    // a sample beside them in that folder: nothing suggested
    expect(blankQuestion([at("/d/Blanks/blank 1.tif"), at("/d/Blanks/s1.tif")])!.suggestBlanks).toBeNull();
    // a folder of samples named control is a condition, not a folder of blanks
    expect(blankQuestion([at("/d/Vehicle/Control 1.tif"), at("/d/Vehicle/Control 2.tif"), at("/d/A/s1.tif")])!.suggestBlanks).toBeNull();
  });

  it("asks about a file named just control, but never takes the name as evidence of a blank: a control may be a sample", () => {
    expect(blankQuestion([at("/d/A/control.oib"), at("/d/A/s1.oib")])!.suggestBlanks).toBeNull();
    expect(blankQuestion([at("/d/A/Control.ome.tif"), at("/d/A/s1.tif"), at("/d/B/control.tif"), at("/d/B/s1.tif")])!.suggestBlanks).toBeNull();
    expect(blankQuestion([at("/d/A/control.oib")])!.suggestBlanks).toBeNull();
    expect(blankQuestion([at("/d/A/control 1.oib"), at("/d/A/s1.oib")])!.suggestBlanks).toBeNull();
  });

  it("asks about the experiment's samples in their conditions, never its extra fields", () => {
    const stack = (id: string, role: "primary" | "aux" = "primary") => ({ id, path: `/d/${id}.tif`, label: null, role, suggestion: null });
    const draft = { folder: "/d", control: null, conditions: [{ id: "a", name: "Gel", color: 0, blanks: [], stacks: [stack("s1"), stack("blank"), stack("blank 2", "aux")] }] };
    expect(runStacks(draft)).toEqual([{ path: "/d/s1.tif", condition: "Gel" }, { path: "/d/blank.tif", condition: "Gel" }]);
  });

  it("names the files in its first line, two at most", () => {
    expect(questionLine(["/d/A/control.oib"])).toBe("1 file looks like a blank (control.oib).");
    expect(questionLine(["/a/x 1.tif", "/a/x 2.tif"])).toBe("2 files look like blanks (x 1.tif, x 2.tif).");
    expect(questionLine(["/a/control.oib", "/a/blank.tif", "/b/no fluo.tif"])).toBe("3 files look like blanks (control.oib, blank.tif, …).");
    // one name in every condition: said once, never "control.oib, control.oib, …"
    const four = ["A", "B", "C", "D"].map((c) => `/d/${c}/control.oib`);
    expect(questionLine(four, 4)).toBe("4 files named control.oib, one in each condition, look like blanks.");
    expect(questionLine(four, 2)).toBe("4 files named control.oib look like blanks.");
  });
});

describe("a file Explore used as the blank", () => {
  const files = ["A", "B", "C", "D"].flatMap((c) => [at(`/d/${c}/control.oib`), at(`/d/${c}/dextran 1.oib`), at(`/d/${c}/dextran 2.oib`)]);
  it("is suggested as a blank, named, whether chosen in Explore or left to its default", () => {
    expect(blankQuestion(files, true, null, { folder: "/d/B" })!.suggestBlanks).toBe("you used control.oib as the blank in Explore");
    expect(blankQuestion(files, true, null, { folder: "/d/B", path: "/elsewhere/control.oib" })!.suggestBlanks).toBe("you used control.oib as the blank in Explore");
  });

  it("is asked cold when Explore used none, another file, or the analysis takes no blanks", () => {
    expect(blankQuestion(files, true, null, { folder: "/d/B", path: null })!.suggestBlanks).toBeNull();
    expect(blankQuestion(files, true, null, { folder: "/d/B", path: "/d/B/other.oib" })!.suggestBlanks).toBeNull();
    expect(blankQuestion(files, true, null, { folder: "/d/E" })!.suggestBlanks).toBeNull();
    expect(blankQuestion(files, false, null, { folder: "/d/B" })!.suggestBlanks).toBeNull();
  });
});
