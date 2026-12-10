import { afterEach, describe, expect, it } from "vitest";
import { measuredInPixels } from "./dataNotes";
import { metricInfo, setPixelUnits } from "./metrics";
import { columnLabel } from "@/features/results/columnNames";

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
