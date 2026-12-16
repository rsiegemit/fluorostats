import { afterEach, describe, expect, it } from "vitest";
import { measuredInPixels, measuredInSlices, runUnits } from "./dataNotes";
import { depthUnitsOf, holdPixelUnits, labelWithUnit, metricInfo, releasePixelUnits, setPixelUnits, shownUnits } from "./metrics";
import { columnLabel } from "./columnLabel";

const note = (file: string) => ({ code: "uncalibrated", text: `${file}: no y/x calibration found in the file; assuming 1.0 µm per pixel.` });

afterEach(() => setPixelUnits(false));

describe("a run of files with no pixel size", () => {
  it("is measured in pixels only when every file it read lacks one and none was given", () => {
    const files = { files: ["/d/A/a.png", "/d/B/b.png"] };
    expect(measuredInPixels({ notes: [note("A/a.png"), note("B/b.png")], files_read: files })).toBe(true);
    expect(measuredInPixels({ notes: [note("A/a.png")], files_read: files })).toBe(false);
    expect(measuredInPixels({ notes: [note("A/a.png"), { code: "pixel_size_given", text: "B/b.png: given" }], files_read: { files: ["/d/A/a.png"] } })).toBe(false);
    expect(measuredInPixels({ notes: [{ code: "uncalibrated", text: "A/a.tif: no z calibration found in the file" }], files_read: { stacks: ["/d/A/a.tif"] } })).toBe(false);
    expect(measuredInPixels(null)).toBe(false);
  });

  it("reads which axes lack a size from the note's axes field, never its text (r37 walk F-3)", () => {
    const files = { stacks: ["/d/A/a.tif", "/d/B/b.tif"] };
    const said = (file: string, axes: string[]) => ({ code: "uncalibrated", axes, text: `${file}: see the file` });
    expect(measuredInPixels({ notes: [said("A/a.tif", ["z", "y", "x"]), said("B/b.tif", ["y", "x"])], files_read: files })).toBe(true);
    expect(measuredInPixels({ notes: [said("A/a.tif", ["z"]), said("B/b.tif", ["z"])], files_read: files })).toBe(false);
  });

  it("keeps the newest view's units when an older view lets go after it drew (cycle lib #10)", () => {
    // a route change: the uncalibrated run's view draws, then the view it replaced unmounts
    holdPixelUnits("experiment", false);
    holdPixelUnits("run", true);
    releasePixelUnits("experiment");
    expect(metricInfo("total_length_um").unit).toBe("px");
    releasePixelUnits("run");
    expect(metricInfo("total_length_um").unit).toBe("µm");
  });

  it("says its lengths, areas and densities in pixels", () => {
    expect(metricInfo("total_length_um").unit).toBe("µm");
    setPixelUnits(true);
    expect(metricInfo("total_length_um").unit).toBe("px");
    expect(metricInfo("ring_lumen_area_um2").unit).toBe("px²");
    expect(metricInfo("junction_density_per_mm3").label).toBe("Junctions per 10⁹ voxels");
    expect(metricInfo("volume_fraction").unit).toBeUndefined();
    expect(columnLabel("depth_um", "depth")).toBe("Depth (px)");
    setPixelUnits(false);
    expect(metricInfo("junction_density_per_mm3").label).toBe("Junctions per mm³");
    expect(columnLabel("depth_um", "depth")).toBe("Depth (µm)");
  });
});

// the note's text says nothing a unit could be read from: only its `axes` field decides (never the text)
const zNote = (file: string) => ({ code: "uncalibrated", axes: ["z"], text: `${file}: see the file` });

describe("a depth analysis of files with their in-plane size and no z-step", () => {
  it("is in slices from the axes a stack or a note says are missing, with or without the in-plane size (r33 real-data N-1, r37 walk F-3)", () => {
    expect(depthUnitsOf(new Set(["z"]))).toBe("slices");
    expect(depthUnitsOf(new Set(["z", "y", "x"]))).toBe("slices");
    expect(depthUnitsOf(new Set(["x", "y"]))).toBe(false);
    expect(depthUnitsOf(new Set())).toBe(false);
    const files = { stacks: ["/d/A/a.tif", "/d/B/b.tif"] };
    const config = { notes: [zNote("A/a.tif"), zNote("B/b.tif")], files_read: files };
    expect(measuredInSlices(config)).toBe(true);
    expect(measuredInPixels(config)).toBe(false);
    expect(runUnits(config, true)).toBe("slices");
    // a run of anything but depth keeps its units
    expect(runUnits(config, false)).toBe(false);
    // one file with its z-step, or a z-step given for the run: not slices; a file lacking more than the z-step still lacks it
    expect(measuredInSlices({ notes: [zNote("A/a.tif")], files_read: files })).toBe(false);
    expect(measuredInSlices({ notes: [zNote("A/a.tif"), { code: "uncalibrated", axes: ["z", "y", "x"], text: "B/b.tif: x" }], files_read: files })).toBe(true);
    // nothing calibrated: depth is in slices, its lengths in the plane in pixels (a run that is not of depth)
    const none = { notes: [{ code: "uncalibrated", axes: ["z", "y", "x"], text: "A/a.tif: no z/y/x calibration found in the file" }, { code: "uncalibrated", axes: ["z", "y", "x"], text: "B/b.tif: no z/y/x calibration found in the file" }], files_read: files };
    expect(runUnits(none, true)).toBe("slices");
    expect(runUnits(none, false)).toBe(true);
    // a z-step given for the run leaves no z note on the files it covers: fewer files lack only z than were read
    expect(measuredInSlices({ notes: [zNote("A/a.tif")], files_read: files })).toBe(false);
    expect(measuredInSlices({ notes: [zNote("A/a.tif"), { code: "pixel_size_given", size_um: { z: 2 }, text: "B/b.tif: given" }], files_read: files })).toBe(false);
    // an in-plane size given for the run is an in-plane size: the files still lack the z-step, so depth is in slices (r35 prep gaps)
    const given = (file: string) => ({ code: "pixel_size_given", size_um: { y: 0.5, x: 0.5 }, text: `${file}: given` });
    const givenConfig = { notes: [given("A/a.tif"), zNote("A/a.tif"), given("B/b.tif"), zNote("B/b.tif")], files_read: files };
    expect(measuredInSlices(givenConfig)).toBe(true);
    expect(runUnits(givenConfig, true)).toBe("slices");
    expect(measuredInSlices({ ...givenConfig, notes: [given("A/a.tif"), zNote("A/a.tif")] })).toBe(false);
    expect(measuredInSlices(null)).toBe(false);
    expect(runUnits({ notes: [note("A/a.png"), note("B/b.png")], files_read: { files: ["/d/A/a.png", "/d/B/b.png"] } }, true)).toBe(true);
  });

  it("says depth ranges and readouts in slices, and leaves the in-plane units alone", () => {
    setPixelUnits("slices");
    expect(columnLabel("depth_um", "depth")).toBe("Depth (slices)");
    expect(metricInfo("lambda_um").unit).toBe("slices");
    expect(shownUnits("0–200 µm")).toBe("0–200 slices");
    expect(shownUnits("Within one z-step (< 1 µm)")).toBe("Within one z-step (< 1 slice)");
    expect(shownUnits("Beyond the stack (> 21 µm)")).toBe("Beyond the stack (> 21 slices)");
    expect(shownUnits("Area (µm²) and volume (µm³)")).toBe("Area (µm²) and volume (µm³)");
    expect(labelWithUnit("Normalised AUC, 0–200 slices", "slices")).toBe("Normalised AUC (slices), 0–200 slices");
    setPixelUnits(true);
    expect(columnLabel("depth_um", "depth")).toBe("Depth (px)");
    setPixelUnits(false);
    expect(columnLabel("depth_um", "depth")).toBe("Depth (µm)");
  });
});
