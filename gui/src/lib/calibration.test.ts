import { describe, expect, it } from "vitest";
import { calibrationOf, imagingCalibration, metaCalibration } from "./calibration";

const stack = (voxel_um: [number, number, number], missing: string[] = []) => ({ voxel_um, missing: new Set(missing) });

describe("the pixel size a form converts by", () => {
  it("is the one every stack records, the geometric mean of y and x, and the z-step", () => {
    expect(calibrationOf([stack([2, 0.5, 0.5]), stack([2, 0.5, 0.5])])).toEqual({ xy: 0.5, z: 2 });
    expect(calibrationOf([stack([2, 0.4, 0.9])])?.xy).toBeCloseTo(0.6, 10);
  });

  it("is none when stacks disagree, or a stack lacks the axis", () => {
    expect(calibrationOf([stack([2, 0.5, 0.5]), stack([2, 0.65, 0.65])])).toBeNull();
    expect(calibrationOf([stack([1, 1, 1], ["y", "x"])])).toBeNull();
    expect(calibrationOf([])).toBeNull();
    // one z-step differing leaves the volume unconverted, not the area
    expect(calibrationOf([stack([2, 0.5, 0.5]), stack([3, 0.5, 0.5])])).toEqual({ xy: 0.5, z: null });
    expect(calibrationOf([stack([1, 0.5, 0.5], ["z"])])).toEqual({ xy: 0.5, z: null });
  });

  it("takes the size given for the run over a file's, and for the axes it lacks", () => {
    expect(calibrationOf([stack([1, 1, 1], ["z", "y", "x"])], { pixel_size_um: 0.25, z_step_um: 1.5 })).toEqual({ xy: 0.25, z: 1.5 });
    expect(calibrationOf([stack([2, 0.5, 0.5])], { pixel_size_um: 0, z_step_um: 0 })).toEqual({ xy: 0.5, z: 2 });
  });

  it("is read from Explore's stack and from an experiment's stacks the same way", () => {
    expect(metaCalibration({ voxel_size_um: [2, 0.5, 0.5], missing_axes: [] })).toEqual({ xy: 0.5, z: 2 });
    expect(metaCalibration({ voxel_size_um: [1, 1, 1], missing_axes: ["z", "y", "x"] })).toBeNull();
    expect(metaCalibration(undefined)).toBeNull();
    const read = new Map([
      ["a", { voxel_um: [2, 0.5, 0.5] as [number, number, number], calibrated: true }],
      ["b", { voxel_um: [2, 0.5, 0.5] as [number, number, number], calibrated: true }],
    ]);
    expect(imagingCalibration(read)).toEqual({ xy: 0.5, z: 2 });
    read.set("c", { voxel_um: [1, 1, 1], calibrated: false });
    expect(imagingCalibration(read)).toBeNull();
  });
});
