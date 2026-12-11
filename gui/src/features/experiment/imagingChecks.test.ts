import { describe, expect, it } from "vitest";
import { imagingNotes, unmeasurable } from "./imagingChecks";
import type { Imaging } from "./thumbs";
import { unreadableProblems } from "./unreadable";

const im = (over: Partial<Imaging> = {}): Imaging => ({ shape: [2, 20, 320, 320], voxel_um: [4.8, 0.828, 0.828], calibrated: true, channels: ["Alexa Fluor 488", "PI"], constant: null, ...over });

describe("checks across an experiment's stacks", () => {
  it("never measures a single 2D image with an analysis of depth, nor an all-zero stack with any", () => {
    const imaging = new Map([
      ["/d/A/flat.png", im({ shape: [1, 1, 64, 64] })],
      ["/d/A/zeros.tif", im({ constant: 0 })],
      ["/d/A/good.oib", im()],
    ]);
    const q3 = unmeasurable(imaging, "quant3d");
    expect([...q3.keys()]).toEqual(["/d/A/flat.png", "/d/A/zeros.tif"]);
    expect(q3.get("/d/A/flat.png")).toBe("it is a single 2D image, and this analysis measures z-stacks");
    expect(q3.get("/d/A/zeros.tif")).toBe("every voxel holds 0, so there is no signal to measure");
    expect([...unmeasurable(imaging, "quant2d").keys()]).toEqual(["/d/A/zeros.tif"]);
    const stack = (id: string, path: string) => ({ id, path, label: null, role: "primary" as const, suggestion: null });
    const both = { folder: "/d", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [stack("f", "/d/A/flat.png"), stack("z", "/d/A/zeros.tif")] }] };
    expect(unreadableProblems(both, q3, new Set(q3.keys()))[0]!.text).toBe(
      "2 files cannot be measured: flat.png (it is a single 2D image, and this analysis measures z-stacks) and zeros.tif (every voxel holds 0, so there is no signal to measure). Leave them out to run the rest.",
    );
    const draft = { folder: "/d", control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [{ id: "s", path: "/d/A/zeros.tif", label: null, role: "primary" as const, suggestion: null }] }] };
    expect(unreadableProblems(draft, q3, new Set(q3.keys()))[0]!.text).toBe("zeros.tif cannot be measured: every voxel holds 0, so there is no signal to measure. Leave it out to run the rest.");
  });

  it("says when stacks were imaged at several pixel sizes or with other channels, and nothing when they agree", () => {
    const mixed = new Map([
      ["/d/A/Bottom1.oib", im({ voxel_um: [4.8, 3.977, 3.977] })],
      ["/d/A/Top3.oib", im()],
      ["/d/A/Top4.oib", im()],
      ["/d/B/x.oib", im({ voxel_um: [5, 0.935, 0.935], channels: ["FITC", "PI"] })],
      ["/d/B/uncal.png", im({ voxel_um: [1, 1, 1], calibrated: false })],
    ]);
    expect(imagingNotes(mixed)).toEqual([
      "The stacks were imaged at 3 pixel sizes: 0.828 µm (2 stacks), 0.935 µm (1 stack: x.oib) and 3.98 µm (1 stack: Bottom1.oib). Fractions compare across them; lengths, counts and areas per field depend on the field imaged.",
      "The stacks carry different channels: Alexa Fluor 488 / PI in 4 stacks and FITC / PI in x.oib. Check that the measured channel is the same dye in every one.",
    ]);
    expect(imagingNotes(new Map([["/a", im()], ["/b", im()]]))).toEqual([]);
    // no channel names: told apart by their count, never matched by a missing name; uncalibrated sizes are not compared
    const unnamed = new Map([
      ["/d/一/a.tif", im({ shape: [1, 5, 8, 8], channels: [], calibrated: false })],
      ["/d/二/b.tif", im({ shape: [3, 5, 8, 8], channels: ["", "", ""], calibrated: false })],
      ["/d/二/c.tif", im({ shape: [3, 5, 8, 8], channels: [], calibrated: false })],
    ]);
    expect(imagingNotes(unnamed)).toEqual(["The stacks carry different channels: 3 unnamed channels in 2 stacks and 1 unnamed channel in a.tif. Check that the measured channel is the same dye in every one."]);
  });

  it("says how many stacks a note is of while the others are still being read", () => {
    const two = new Map([["/a", im()], ["/b", im({ voxel_um: [4.8, 0.621, 0.621] })]]);
    expect(imagingNotes(two, 5)).toEqual([
      "The stacks were imaged at 2 pixel sizes: 0.621 µm (1 stack: b) and 0.828 µm (1 stack: a). Fractions compare across them; lengths, counts and areas per field depend on the field imaged (2 of 5 stacks checked so far).",
    ]);
    expect(imagingNotes(two, 2)[0]).not.toContain("checked so far");
  });
});
