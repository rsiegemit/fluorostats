import { describe, expect, it } from "vitest";
import { folderFact, titleParts } from "./RunIndex";
import { exportName } from "./runSaveName";

describe("where a run's title may break", () => {
  it("after an underscore and before a dot, so a name keeps its extension whole", () => {
    expect(titleParts("Gel_A_run.v2.tif")).toEqual(["Gel_", "A_", "run", ".v2", ".tif"]);
    expect(titleParts("Dye penetration: Gel A vs Gel B")).toEqual(["Dye penetration: Gel A vs Gel B"]);
    expect(titleParts("_lead.")).toEqual(["_", "lead", "."]);
  });
});

describe("an opened run's header", () => {
  it("names its folder under a title its record gives, so two runs of one title are told apart (r10 walk-1 L9)", () => {
    expect(folderFact("Dye penetration: Gel A vs Gel B", "/d/runs/Run 2")).toBe("Folder Run 2");
    expect(folderFact("Run 2", "/d/runs/Run 2")).toBeNull();
  });
});

describe("the name a run's file saves as", () => {
  it("is the run's, then the file as the menu names it, never its machine name alone (r13 desktop X3)", () => {
    expect(exportName("Gel run — Dye penetration", "Per stack", "auc_per_stack.csv")).toBe("Gel run — Dye penetration — Per stack.csv");
    expect(exportName("Gel run", "record", "run_config.json")).toBe("Gel run — record.json");
    expect(exportName("Gel run", "A/B: ratio", "ratio")).toBe("Gel run — A-B- ratio");
  });
});
