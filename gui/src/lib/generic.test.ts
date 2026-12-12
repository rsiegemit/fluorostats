// Heuristics that must hold for any lab's data, not one dataset's: the analysis opened first, AUC windows
// fitted to the stacks, dates in folder names, material words in any script, and which files Run asks about.
import { CATALOG } from "@/test/catalog";
import { blankQuestion } from "@/features/experiment/blankQuestion";
import { referenceDepthUm, stackDepthUm, windowsForDepth, withDepthWindows } from "./aucWindows";
import { materialWords, namesMaterialOf } from "./blankMatch";
import { defaultAnalysis, rememberAnalysis } from "./defaultAnalysis";
import { datasetName } from "./runName";

describe("the analysis opened before one is chosen", () => {
  beforeEach(() => window.localStorage.clear());

  it("is the most general one for the stack, never one made for a single kind of experiment", () => {
    expect(CATALOG.map((a) => a.id)).toEqual(["quant3d", "quant2d", "viability", "depth", "domains"]);
    expect(defaultAnalysis(CATALOG)?.id).toBe("quant3d");
    expect(defaultAnalysis(CATALOG, 40)?.id).toBe("quant3d");
    expect(defaultAnalysis(CATALOG, 1)?.id).toBe("quant2d");
    expect(defaultAnalysis(CATALOG.filter((a) => a.id === "depth" || a.id === "domains"))?.id).toBe("depth");
    expect(defaultAnalysis([])).toBeUndefined();
  });

  it("is the one chosen last, while the catalog has it", () => {
    rememberAnalysis("viability");
    expect(defaultAnalysis(CATALOG, 1)?.id).toBe("viability");
    expect(defaultAnalysis(CATALOG.filter((a) => a.id !== "viability"))?.id).toBe("quant3d");
  });
});

describe("AUC windows fitted to the stacks", () => {
  const catalogWindows = [[0, 100], [0, 200], "full"];

  it("keep the catalog's windows when they lie within the shallowest stack", () => {
    expect(windowsForDepth(catalogWindows, 479)).toBe(catalogWindows);
    expect(windowsForDepth(catalogWindows, null)).toBe(catalogWindows);
    expect(windowsForDepth(["full"], 30)).toEqual(["full"]);
  });

  it("are taken from the depth of a thinner stack, in tidy values", () => {
    expect(windowsForDepth(catalogWindows, 143)).toEqual([[0, 70], [0, 140], "full"]);
    expect(windowsForDepth(catalogWindows, 60)).toEqual([[0, 30], [0, 60], "full"]);
    expect(windowsForDepth(catalogWindows, 7)).toEqual([[0, 4], [0, 5], "full"]);
    // half the depth to the nearest tidy value, the whole depth down to one (never past the stack)
    expect(windowsForDepth(catalogWindows, 139.2)).toEqual([[0, 70], [0, 130], "full"]);
    expect(windowsForDepth(catalogWindows, 1.5)).toEqual([[0, 1], "full"]);
    expect(windowsForDepth(catalogWindows, 2.5)).toEqual([[0, 1], [0, 2], "full"]);
  });

  it("never end inside the slices each profile is normalised to", () => {
    // five 1 µm slices: 4 µm deep, normalised to its first 3 (down to 2 µm), so 0–2 would read the reference itself
    const tiny = { shape: [1, 5, 12, 12] as [number, number, number, number], voxel_size_um: [1, 1, 1] as [number, number, number] };
    expect(referenceDepthUm(tiny)).toBe(2);
    expect(windowsForDepth(catalogWindows, stackDepthUm(tiny), referenceDepthUm(tiny))).toEqual([[0, 4], "full"]);
    expect(windowsForDepth(catalogWindows, 2, 2)).toEqual(["full"]);
    expect(referenceDepthUm({ shape: [1, 1, 4, 4], voxel_size_um: [2, 1, 1] })).toBe(0);
    expect(referenceDepthUm({ shape: [1, 2, 4, 4], voxel_size_um: [2, 1, 1] })).toBe(0);
  });

  it("read a stack's depth from its slices and z step, and leave settings without windows as they are", () => {
    expect(stackDepthUm({ shape: [1, 31, 10, 10], voxel_size_um: [4.8, 1, 1] })).toBeCloseTo(144);
    expect(stackDepthUm({ shape: [1, 1, 10, 10], voxel_size_um: [2, 1, 1] })).toBe(0);
    const values = { auc_windows_um: catalogWindows, channel: 0 };
    expect(withDepthWindows(values, 500)).toBe(values);
    expect(withDepthWindows(values, 100)).toEqual({ auc_windows_um: [[0, 50], [0, 100], "full"], channel: 0 });
    expect(withDepthWindows({ channel: 0 }, 100)).toEqual({ channel: 0 });
  });
});

describe("a dataset's name from its folder", () => {
  it("drops a trailing calendar date and keeps numbers that are no date", () => {
    expect(datasetName("/d/Study 19.11.2026")).toBe("Study");
    expect(datasetName("/d/Exp 11-19-2026")).toBe("Exp");
    expect(datasetName("/d/Exp 19.11.26")).toBe("Exp");
    expect(datasetName("/d/Run 20261119")).toBe("Run");
    for (const kept of ["Gel 1-2-10", "Plate_12345678", "Doses 0.1.10", "Batch_3.5.24", "Run 2026-13-40", "Lot 31.31.2020"]) expect(datasetName(`/d/${kept}`)).toBe(kept);
  });
});

describe("material words", () => {
  it("are words of letters in any script", () => {
    expect(materialWords("Gélatine 1")).toEqual(["gélatine"]);
    expect(materialWords("明胶 blank")).toEqual(["明胶"]);
    expect(materialWords("ゼラチン 2")).toEqual(["ゼラチン"]);
    expect(materialWords("PEG-DA 10% unstained")).toEqual(["peg", "da"]);
    expect(namesMaterialOf("/d/Gélatine blank.tif", "Gélatine 1")).toBe(true);
    expect(namesMaterialOf("/d/Gélatine blank.tif", "Agarose tine 1")).toBe(false);
    expect(namesMaterialOf("/d/明胶 blank.tif", "明胶 1")).toBe(true);
  });
});

describe("the files Run asks about as maybe blanks", () => {
  const at = (path: string) => ({ path, condition: path.split("/")[2]! });
  const stacks = [at("/d/Control/Control 1.tif"), at("/d/Control/Control 2.tif"), at("/d/Treated/t1.tif"), at("/d/Treated/no dye.tif")];

  it("are those named like blanks, and one named control outside a control condition only for an analysis that takes blanks", () => {
    // a Control condition's "Control 1", "Control 2" are its samples
    expect(blankQuestion(stacks, true)!.files).toEqual(["/d/Treated/no dye.tif"]);
    const elsewhere = [at("/d/Treated/control 1.tif"), at("/d/Treated/t1.tif")];
    expect(blankQuestion(elsewhere, true)!.files).toEqual(["/d/Treated/control 1.tif"]);
    expect(blankQuestion(elsewhere, false)).toBeNull();
    expect(blankQuestion(stacks, false)!.files).toEqual(["/d/Treated/no dye.tif"]);
    expect(blankQuestion([at("/d/A/uncontrolled 1.tif"), at("/d/A/s1.tif")], true)).toBeNull();
  });
});
