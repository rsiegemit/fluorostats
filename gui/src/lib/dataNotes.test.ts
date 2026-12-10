import { describe, expect, it } from "vitest";
import { dataNoteSentences, dataNoteWarnings, runDataNotes } from "./dataNotes";

const config = {
  notes: [
    { code: "uncalibrated", text: "A/s1.tif: no z/y/x calibration found in the file; assuming 1.0 µm per pixel." },
    { code: "uncalibrated", text: "B/s1.tif: no z/y/x calibration found in the file; assuming 1.0 µm per pixel." },
    { code: "time_points", text: "A/s1.tif: a time-lapse of 5 time points: only the first is measured." },
    { code: "nan", text: "A/s2.tif: 10.53% of the voxels are not a number (NaN)." },
    { code: "nan", text: "A/s2.tif: 10.53% of the voxels are not a number; they were counted as background." },
    { code: "channel_position", text: "A/s1.tif: no channel name shows which of the 3 channels to measure; measured channel 2 (Cy5), taken by position." },
    { code: "something_new", text: "A/s1.tif: a note this interface does not know." },
    { code: 3, text: "not a note" },
  ],
};

describe("what a run noted about its data", () => {
  it("reads only well-formed notes", () => {
    expect(runDataNotes(config)).toHaveLength(7);
    expect(runDataNotes(null)).toEqual([]);
    expect(runDataNotes({ notes: "x" })).toEqual([]);
  });

  it("warns once per kind, counting the files each names", () => {
    const warnings = dataNoteWarnings(config);
    expect(warnings.map((w) => w.summary)).toEqual([
      "2 files with no pixel size: lengths, areas and densities are in pixels",
      "1 time-lapse file: only the first time point was measured",
      "1 file with voxels that are not a number",
      "1 file measured on a channel taken by position, not by name",
      "A/s1.tif: a note this interface does not know.",
    ]);
    expect(warnings[0]!.detail).toContain("B/s1.tif");
  });

  it("writes the Methods sentences, with the maximum over time and a given size when the run used them", () => {
    expect(dataNoteSentences(config)).toEqual([
      "Two files recorded no pixel size; their lengths, areas and densities are in pixels (1 µm per pixel was assumed), not micrometres.",
      "One file was a time-lapse; only the first time point was measured.",
      "One file held voxels that are not a number (masked, or outside a registered field); they were left out of intensity profiles and counted as background where the signal was segmented.",
      "In 1 file, no channel name showed which channel to measure; it was taken by its position.",
    ]);
    const given = {
      notes: [
        { code: "pixel_size_given", text: "a.png: no y/x calibration in the file; using the size given for the run (y 0.5 µm, x 0.5 µm)." },
        { code: "time_points", text: "a.tif: a time-lapse of 3 time points: taking the maximum over time." },
        { code: "time_points", text: "b.tif: a time-lapse of 3 time points: taking the maximum over time." },
        { code: "negative", text: "a.tif: 90% of the voxels are below zero (signed data); they were set to 0 for the depth profile." },
        { code: "saturated", text: "a.tif: 2% of the pixels are at 255." },
        { code: "no_contrast", text: "c.tif: every voxel holds 0." },
        { code: "lossy", text: "d.jpg: a JPEG." },
        { code: "index_axis", text: "e.nd2: keeping only position 0 of 3." },
      ],
    };
    expect(dataNoteSentences(given)).toEqual([
      "One file recorded no pixel size and was measured with the size given for the run (y 0.5 µm, x 0.5 µm).",
      "Two files were time-lapses; the maximum over time at every voxel was measured.",
      "In 1 file, values below zero (signed data) were set to 0 before the depth profiles were measured.",
      "One file had saturated pixels (at the largest value of the data type), so the brightest intensities are clipped.",
      "One file held one value everywhere (no contrast).",
      "One lossily compressed JPEG file was measured; JPEG intensities are not those imaged.",
      "One file held several positions or steps; only the first was read.",
    ]);
    expect(dataNoteWarnings(given).map((w) => w.summary)).toContain("2 time-lapse files: the maximum over time was measured");
    expect(dataNoteSentences({ notes: [{ code: "negative", text: "a.tif: values go down to -4, below zero." }] })).toEqual(["One file held values below zero (signed data)."]);
  });
});
