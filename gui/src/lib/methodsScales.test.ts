import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { areaUnitSentence, imagedAtPhrase, pixelSizePhrase, scalesSentence } from "./methodsScales";

const COLUMNS = ["file", "condition", "voxel_size_um"];
const row = (size: string) => ["a.tif", "A", size];

describe("the pixel sizes and z-steps a folder run's samples were imaged at (r14 walk-2 M-a)", () => {
  it("counts each distinct size to three figures, with its range", () => {
    const rows = [row("(0.8, 0.6213592, 0.6213592)"), row("(0.8, 0.621, 0.621)"), row("(5.98, 3.98, 3.98)"), row("(2, 1.24, 1.24)")];
    expect(imagedAtPhrase(COLUMNS, rows)).toBe("3 pixel sizes (0.621–3.98 µm) and 3 z-steps (0.8–5.98 µm)");
  });

  it("names only what differs, and nothing when the samples share one scale or the table does not record it", () => {
    expect(imagedAtPhrase(COLUMNS, [row("(1, 0.5, 0.5)"), row("(2, 0.5, 0.5)")])).toBe("2 z-steps (1–2 µm)");
    expect(imagedAtPhrase(COLUMNS, [row("(0.5, 0.5)"), row("(1, 1)")])).toBe("2 pixel sizes (0.5–1 µm)");
    expect(imagedAtPhrase(COLUMNS, [row("(1, 0.5, 0.5)"), row("(1, 0.5, 0.5)")])).toBe("");
    expect(imagedAtPhrase(["file"], [["a.tif"]])).toBe("");
    expect(imagedAtPhrase(COLUMNS, [row("unknown"), ["b.tif", "B", null]])).toBe("");
  });

  it("says which settings are in pixels or voxels, and nothing when none is", () => {
    const at = "9 pixel sizes (0.621–3.98 µm) and 4 z-steps (0.8–5.98 µm)";
    expect(scalesSentence(at, { sigma: 1, min_size: 64 }, true)).toBe(
      "The stacks were acquired at 9 pixel sizes (0.621–3.98 µm) and 4 z-steps (0.8–5.98 µm); the smoothing and the minimum object size are set in pixels and voxels, so they span different physical sizes across stacks.",
    );
    expect(scalesSentence("2 pixel sizes (0.5–1 µm)", { bg_radius: 50 }, false)).toBe(
      "The images were acquired at 2 pixel sizes (0.5–1 µm); the background radius is set in pixels, so it spans different physical sizes across images.",
    );
    expect(scalesSentence(at, { sigma: 0, min_size: 0 }, true)).toBe("");
    expect(scalesSentence("", { sigma: 1 }, true)).toBe("");
  });

  it("is said in a 3D run's Methods", () => {
    const config = { tool: "quant3d", fluorostats_version: "1.0", input_dir: "/d", sigma: 1, min_size: 64 };
    const text = methodsParagraph(config, undefined, null, [], { imagedAt: "2 pixel sizes (0.621–3.98 µm)" });
    expect(text).toContain("The stacks were acquired at 2 pixel sizes (0.621–3.98 µm); the smoothing and the minimum object size are set in pixels and voxels");
  });
});

describe("a 2D run's cluster areas in Methods (r15 paper N12)", () => {
  it("states their unit and the pixel size the images record", () => {
    expect(pixelSizePhrase(COLUMNS, [row("(1, 0.6213592, 0.6213592)"), row("(1, 0.621, 0.621)")])).toBe("0.621 µm");
    expect(pixelSizePhrase(COLUMNS, [row("(1, 0.5, 0.5)"), row("(1, 1, 1)")])).toBe("0.5–1 µm");
    expect(pixelSizePhrase(["file"], [["a.tif"]])).toBe("");
    const config = { tool: "quant2d", fluorostats_version: "1.0", input_dir: "/d" };
    expect(methodsParagraph(config, undefined, null, [], { pixelSize: "0.621 µm" })).toContain("Cluster areas are given in µm², from the pixel size the images record (0.621 µm).");
    expect(methodsParagraph({ ...config, tool: "quant3d" }, undefined, null, [], { pixelSize: "0.621 µm" })).not.toContain("Cluster areas");
    expect(areaUnitSentence("1 µm", true)).toBe("Cluster areas are given in px², as the images record no pixel size.");
    expect(areaUnitSentence(undefined, false)).toBe("Cluster areas are given in µm².");
  });

  it("says given for a size the user gave, recorded for one the files hold, and both when mixed (r37 real-data N3)", () => {
    expect(areaUnitSentence("0.956 µm", false, "given")).toBe("Cluster areas are given in µm², from the pixel size given for the run (0.956 µm).");
    expect(areaUnitSentence("0.956 µm", false, "mixed")).toBe(
      "Cluster areas are given in µm², from the pixel size the images record, or the size given for the run for those that record none (0.956 µm).",
    );
    const config = { tool: "quant2d", fluorostats_version: "1.0", input_dir: "/d", files_read: { files: ["/d/a.tif", "/d/b.tif"] } };
    const gave = { code: "pixel_size_given", text: "b.tif: no y/x calibration in the file; using the size given for the run (y 0.956 µm, x 0.956 µm).", size_um: { y: 0.956, x: 0.956 } };
    expect(methodsParagraph({ ...config, notes: [gave] }, undefined, null, [], { pixelSize: "0.956 µm" })).toContain("or the size given for the run for those that record none (0.956 µm).");
  });
});
