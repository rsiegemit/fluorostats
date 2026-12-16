import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { takeSettingLabels } from "./flagWords";
import { plainMessage } from "./plainMessage";

describe("plainMessage", () => {
  it("names a column the command line points at by its name in the app", () => {
    expect(plainMessage("Sample A.oib: AUC window 0–100 µm reaches past the stack's 66 µm; only 66 µm of it is covered (see window_covered_um).")).toBe(
      "Sample A.oib: AUC window 0–100 µm reaches past the stack's 66 µm; only 66 µm of it is covered (see “Depth covered” in the results).",
    );
  });
  it("names a setting the reader is told to check by its name, not its key", () => {
    const said = plainMessage("Sample A 1.tif: no z/y/x calibration found in the file; assuming 1.0 µm per pixel. Check voxel_size_um.");
    expect(said).not.toContain("voxel_size_um");
    expect(said).toMatch(/Check “Voxel size.*”\.$/);
    expect(plainMessage("Check my_gel.tif for damage")).toBe("Check my_gel.tif for damage");
  });
  it("drops a reader's byte offsets and says a damaged file plainly", () => {
    expect(plainMessage("broken.tif: the file is truncated or damaged (invalid page offset 1229168)")).toBe("broken.tif: the file is cut short or damaged");
  });
  describe("the size-limit warning (r38 app-real)", () => {
    const WARNING = "Day 1 a.oib: objects under 53 px (6.8 µm across at this pixel size) were dropped, and that removed most of the dead signal; if the cells are that small here (a low magnification), set seg.min_diameter_um to a size in the sample or a smaller min_size.";
    beforeEach(() => takeSettingLabels([{ params: [{ name: "min_diameter_um", label: "Ignore specks smaller than", kind: "number", group: "seg" }] }]));
    afterEach(() => takeSettingLabels([]));
    it("names the setting by its label in the app, and the pixel form it has no label for as a smaller value", () => {
      expect(plainMessage(WARNING)).toBe(
        "Day 1 a.oib: objects under 53 px (6.8 µm across at this pixel size) were dropped, and that removed most of the dead signal; if the cells are that small here (a low magnification), set “Ignore specks smaller than” to a size in the sample or a smaller value.",
      );
    });
    it("leaves a name the app has no setting for as the engine says it", () => {
      takeSettingLabels([]);
      expect(plainMessage("set seg.min_diameter_um to a size")).toBe("set seg.min_diameter_um to a size");
    });
  });
  it("leaves words alone, parentheses and all, in any script", () => {
    for (const text of ["No calibration in the file (1 µm assumed).", "样本 1 (see below)", "عينة (corrupt)"]) expect(plainMessage(text)).toBe(text);
  });
});
