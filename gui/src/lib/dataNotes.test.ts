import { describe, expect, it } from "vitest";
import { dataNoteSentences, dataNoteWarnings, measuresLeftOut, pixelSizeSource, recordNoteLines, runDataNotes } from "./dataNotes";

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

describe("borders cropped before measuring", () => {
  it("says the crop in the header and in Methods, with the largest share cropped", () => {
    const cropped = {
      notes: [
        { code: "cropped", text: "a.tif: cropped 12 % of the image as a uniform border (kept rows 0–90, columns 4–100 of 100 × 104); turn off cropping if that was the sample." },
        { code: "cropped", text: "b.tif: cropped 40 % of the image as a uniform border (kept rows 10–70, columns 0–100 of 100 × 100); turn off cropping if that was the sample." },
      ],
    };
    expect(dataNoteWarnings(cropped)[0]!.summary).toBe("2 files cropped of a uniform border (up to 40 % of an image)");
    expect(dataNoteSentences(cropped)).toEqual(["Uniform borders were cropped from 2 files before measuring (up to 40 % of an image)."]);
  });
});

describe("an empty channel beside channels that vary", () => {
  it("is not a file with no contrast, and names the channel once (r14 ood N3)", () => {
    const blue = (f: string) => ({ code: "empty_channel", text: `${f}: channel 3 holds 0 at every pixel; the file's other channels vary, so this says nothing of a measure of them.` });
    const rgb = { notes: [blue("Ctrl/a.png"), blue("Ctrl/b.png")] };
    expect(dataNoteWarnings(rgb)[0]!.summary).toBe("2 files with channel 3 holding one value everywhere, beside channels that vary");
    expect(recordNoteLines(rgb)[0]).not.toMatch(/no contrast/);
    const two = { notes: [blue("a.png"), { ...blue("b.png"), text: "b.png: channel 1 holds 7 at every pixel; …" }] };
    expect(dataNoteWarnings(two)[0]!.summary).toMatch(/^2 files with channels 1 and 3 holding/);
    expect(dataNoteSentences(rgb)).toEqual([]);
  });
});

describe("a picture with signal in only some channels", () => {
  it("is one note per file, from its `signal` field, never one per empty channel (r33 real-data N4)", () => {
    const green = (f: string) => ({ code: "signal_channels", text: `${f}: only the green channel holds signal; …`, signal: [1], empty: [0, 2] });
    const files = { notes: [green("Ctrl/a.png"), green("Ctrl/b.png")] };
    expect(dataNoteWarnings(files)[0]!.summary).toBe("2 files with signal in only channel 2, the other channels holding one value everywhere");
    expect(dataNoteWarnings({ notes: [{ ...green("c.png"), signal: [0, 3] }, green("d.png")] })[0]!.summary).toMatch(/^2 files with signal in only channels 1, 2 and 4/);
    expect(dataNoteWarnings({ notes: [{ code: "signal_channels", text: "e.png: reworded." }] })[0]!.summary).toMatch(/^1 file with signal in only some channels/);
  });
});

describe("time points counted as samples, or time as the condition", () => {
  it("says the repeated measures in the header and in Methods", () => {
    const each = { notes: [{ code: "time_points_as_samples", text: "A/s1.tif: its 5 time points are 5 samples of one condition: pseudo-replication." }] };
    expect(dataNoteWarnings(each)[0]!.summary).toBe("1 time-lapse file counted as several samples: repeated measures of one sample. The run's tables test them as independent (flagged); this view does not");
    expect(dataNoteSentences(each)[0]).toContain("pseudo-replication");
    const byTime = { notes: [{ code: "time_points_as_conditions", text: "A/s1.tif: measured at a time point in each of 3 conditions." }, { code: "time_points_as_conditions", text: "A/s2.tif: measured at a time point in each of 3 conditions." }] };
    expect(dataNoteWarnings(byTime)[0]!.summary).toBe("2 files in every time-point condition: the comparisons do not pair them");
    expect(dataNoteSentences(byTime)).toEqual(["Two files were measured at each time point, time being the condition; the same samples were in every condition, and the comparisons between time points did not pair them."]);
  });
});

describe("the notes of a channel found by elimination, a container's images and a size limit", () => {
  it("says each in the header, on the Record and in Methods", () => {
    const run = {
      notes: [
        { code: "channel_by_elimination", text: "A/s1.tif: channel 2 (Sample) measured: the other channel is a nuclear stain or transmitted light (DAPI). Choose the channel to measure if that is not the signal." },
        { code: "series_as_samples", text: "A/Session.ome.tif: its 3 images (series) are measured as 3 samples, each named by its series." },
        { code: "series_as_samples", text: "B/Session.ome.tif: its 3 images (series) are measured as 3 samples, each named by its series." },
        { code: "size_limit", text: "A/s1.tif: objects under 64 px were dropped, and that removed 91% of the signal; if the cells are that small here (a low magnification: --min-size counts pixels, not µm), set a smaller --min-size.", min_size_px: 64 },
      ],
    };
    expect(dataNoteWarnings(run).map((w) => w.summary)).toEqual([
      "1 file measured on the one channel that is no nuclear stain or transmitted light, not named for a dye",
      "2 multi-image files measured image by image, each image a sample",
      "1 file where the size limit (in pixels) dropped most of the signal",
    ]);
    expect(recordNoteLines(run)[1]).toBe("2 multi-image files measured image by image, each image a sample (A/Session.ome.tif and B/Session.ome.tif).");
    expect(dataNoteSentences(run)).toEqual([
      "In one file, no channel name showed which channel to measure, so the one channel that is no nuclear stain or transmitted light was measured.",
      "Two multi-image files held several images (series, scenes or positions); each image was measured as a sample.",
      "In one file, the minimum object size (counted in pixels, not micrometres) removed most of the segmented signal; at a low magnification a whole cell can be fewer pixels than the limit.",
    ]);
  });
});

describe("several channels named for a green dye", () => {
  // Regression (r23 N18): the header named one file for a note every file carried
  it("is one line for all the files that carry it, in the header and on the Record, the notes behind it", () => {
    const note = (f: string) => ({ code: "channel_first_of_several", text: `${f}: channels 2 and 3 (GFP, AF488) all name a green dye; measured channel 2, the first. Choose the channel to measure if that is not the signal.` });
    const run = { notes: ["Ctrl/Ctrl1.ome.tif", "Ctrl/Ctrl2.ome.tif", "Drug/Drug1.ome.tif"].map(note) };
    const [warning] = dataNoteWarnings(run);
    expect(warning!.summary).toBe("3 files with several channels named for a green dye: the first was measured");
    expect(warning!.detail).toContain("Drug/Drug1.ome.tif: channels 2 and 3");
    expect(recordNoteLines(run)).toEqual(["3 files with several channels named for a green dye: the first was measured (Ctrl/Ctrl1.ome.tif, Ctrl/Ctrl2.ome.tif and Drug/Drug1.ome.tif)."]);
  });
});

describe("blanks averaged over their common depth", () => {
  it("is said in Methods and on the Record when the run noted it, and not otherwise", () => {
    const text = "blanks b1.oib (0–139.2 µm) and b2.oib (0–475.2 µm) are averaged over their common depth, 0–139.2 µm; to cover 0–475.2 µm, use b2.oib alone.";
    const run = { notes: [{ code: "blanks_common_depth", text }] };
    expect(dataNoteSentences(run)).toEqual(["Blanks of different depths were averaged slice by slice over their common depth, 0–139.2 µm."]);
    expect(dataNoteWarnings(run)[0]!.summary).toBe("Blanks averaged over their common depth, 0–139.2 µm");
    expect(dataNoteSentences({ notes: [] })).toEqual([]);
  });
});

describe("the Record's notes on the data", () => {
  it("says each kind once with the files it names, never one sentence per file", () => {
    const lines = recordNoteLines(config);
    expect(lines[0]).toBe("2 files with no pixel size or z-step: lengths, depths, areas, volumes and densities are in pixels and slices (A/s1.tif and B/s1.tif).");
    expect(lines.join(" ").match(/no z\/y\/x calibration/g)).toBeNull();
    // a note that names no file is said as written
    expect(recordNoteLines({ notes: [{ code: "odd", text: "Something odd." }] })).toEqual(["Something odd."]);
  });
});

describe("what a run noted about its data", () => {
  it("reads only well-formed notes", () => {
    expect(runDataNotes(config)).toHaveLength(7);
    expect(runDataNotes(null)).toEqual([]);
    expect(runDataNotes({ notes: "x" })).toEqual([]);
  });

  it("warns once per kind, counting the files each names", () => {
    const warnings = dataNoteWarnings(config);
    expect(warnings.map((w) => w.summary)).toEqual([
      "2 files with no pixel size or z-step: lengths, depths, areas, volumes and densities are in pixels and slices",
      "1 time-lapse file: only the first time point was measured",
      "1 file with voxels that are not a number",
      "1 file measured on a channel taken by position, not by name",
      "A/s1.tif: a note this interface does not know.",
    ]);
    expect(warnings[0]!.detail).toContain("B/s1.tif");
  });

  it("says depths are in slices when a file recorded no z-step", () => {
    const z = { notes: [{ code: "uncalibrated", text: "a.tif: no z/y/x calibration found in the file; assuming 1.0 µm per pixel on that axis." }] };
    expect(dataNoteSentences(z)).toEqual(["One file recorded no pixel size or z-step; its lengths, depths, areas, volumes and densities are in pixels and slices (1 µm per pixel and per slice was assumed), not micrometres."]);
  });

  it("writes the Methods sentences, with the maximum over time and a given size when the run used them", () => {
    expect(dataNoteSentences(config)).toEqual([
      "Two files recorded no pixel size or z-step; their lengths, depths, areas, volumes and densities are in pixels and slices (1 µm per pixel and per slice was assumed), not micrometres.",
      "One file was a time-lapse; only the first time point was measured.",
      "One file held voxels that are not a number (masked, or outside a registered field); they were left out of intensity profiles and counted as background where the signal was segmented.",
      "In one file, no channel name showed which channel to measure, so it was taken by position.",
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
        { code: "read_as_2d", text: "f.tif could not be read as a stack (ValueError: bad IFD); reading it as one 2D image." },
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
      "One file could not be read as a stack, so it was read as one 2D image.",
    ]);
    expect(dataNoteWarnings(given).map((w) => w.summary)).toContain("2 time-lapse files: the maximum over time was measured");
    expect(dataNoteWarnings(given).map((w) => w.summary)).toContain("1 file that could not be read as a stack, read as one 2D image");
    expect(dataNoteSentences({ notes: [{ code: "negative", text: "a.tif: values go down to -4, below zero." }] })).toEqual(["One file held values below zero (signed data)."]);
  });
});

describe("planes read as nobody said (r15 correctness N2)", () => {
  it("says on the board and in Methods what the unlabelled planes were read as", () => {
    const text = (f: string) => `${f}: the file does not say whether its 3 planes are z-slices or channels; they are read as z-slices of one stack (nothing said otherwise).`;
    const unsaid = { notes: [{ code: "planes_unsaid", text: text("A/a.tif") }, { code: "planes_unsaid", text: text("B/b.tif") }] };
    expect(dataNoteWarnings(unsaid)[0]!.summary).toBe("2 files not saying whether their planes are z-slices or channels: read as z-slices");
    expect(dataNoteSentences(unsaid)).toEqual(["Two files did not say whether their planes were z-slices or channels; nothing was chosen, so they were read as z-slices."]);
  });
});

describe("the numbers a note carries as fields (cycle lib #15)", () => {
  // the number is read from its field, whatever the note's text words it; the tests above hold the text of older runs
  const reworded = (file: string, code: string, fields: Record<string, unknown>) => ({ code, text: `${file}: reworded.`, ...fields });

  it("are read from the fields, never from the text", () => {
    const crops = { notes: [reworded("A/a.tif", "cropped", { cropped_pct: 12 }), reworded("B/b.tif", "cropped", { cropped_pct: 40 })] };
    expect(dataNoteSentences(crops)).toEqual(["Uniform borders were cropped from 2 files before measuring (up to 40 % of an image)."]);
    expect(dataNoteSentences({ notes: [reworded("b1.oib", "blanks_common_depth", { common_depth_um: 139.2 })] })).toEqual(["Blanks of different depths were averaged slice by slice over their common depth, 0–139.2 µm."]);
    expect(dataNoteWarnings({ notes: [reworded("a.png", "empty_channel", { channel: 2 })] })[0]!.summary).toBe("1 file with channel 3 holding one value everywhere, beside channels that vary");
    expect(dataNoteSentences({ notes: [reworded("a.png", "pixel_size_given", { size_um: { y: 0.5, x: 0.5 } })] })).toEqual(["One file recorded no pixel size and was measured with the size given for the run (y 0.5 µm, x 0.5 µm)."]);
  });
});

// Regression (r19 N2): the board drew and offered to test the µm measures a mixed-units run left out
describe("the measures a run of mixed units left out", () => {
  const note = { code: "mixed_units", text: "the files mix units", left_out: ["total_length_um", "mean_branch_length_um"] };
  it("are the columns its mixed_units note names", () => expect([...measuresLeftOut({ notes: [note] })]).toEqual(["total_length_um", "mean_branch_length_um"]));
  it("are none for a run whose files share one unit", () => expect(measuresLeftOut({ notes: [] }).size).toBe(0));
});

// Regression (r25 N22, N23): the board named one file of six for a note every file carries, and said "or its setting"
describe("a channel of only two values, read as a mask", () => {
  const mask = (f: string) => ({
    code: "read_as_mask",
    text: `${f}: this channel holds only two values (0 and 255): it was read as a mask (255 is foreground) and measured as given, with no smoothing, background subtraction, threshold, opening or --min-size.`,
  });
  const run = { notes: ["Ctrl/Ctrl1.tif", "Ctrl/Ctrl2.tif", "Drug/Drug1.png"].map(mask) };
  it("is one line for the files that carry it, the Record naming them", () => {
    const [warning] = dataNoteWarnings(run);
    expect(warning!.summary).toBe("3 files with a channel of only two values: read as a mask, measured as given and not thresholded");
    expect(recordNoteLines(run)).toEqual(["3 files with a channel of only two values: read as a mask, measured as given and not thresholded (Ctrl/Ctrl1.tif, Ctrl/Ctrl2.tif and Drug/Drug1.png)."]);
  });
  it("says the flag as the interface does, never as its setting", () => {
    const { detail } = dataNoteWarnings(run)[0]!;
    expect(detail).toContain("opening or the minimum object size.");
    expect(detail).not.toMatch(/--|its setting/);
  });
});

// Regression (r25 N24): a length unit no table reads was named in Explore and the record, not on the board
describe("files whose length unit the program does not read", () => {
  const bare = (f: string, unit: string) => ({
    code: "uncalibrated",
    ...(unit ? { unit: unit.slice(1, -1) } : {}),
    text: `${f}: no z/y/x calibration found in the file${unit ? ` (its length unit ${unit} is not one this program reads, so it was not taken as µm)` : ""}; assuming 1.0 µm per pixel on that axis, so lengths, volumes and densities along it are in pixel units.`,
  });
  it("names the unit where the uncalibrated note is summarised, on the board and the Record", () => {
    const run = { notes: [bare("A/a.tif", "'furlong'"), bare("A/b.tif", "'furlong'")] };
    const said = "2 files with no pixel size or z-step (its length unit 'furlong' is not one this program reads): lengths, depths, areas, volumes and densities are in pixels and slices";
    expect(dataNoteWarnings(run)[0]!.summary).toBe(said);
    expect(recordNoteLines(run)[0]).toBe(`${said} (A/a.tif and A/b.tif).`);
  });
  it("says each unit once, and nothing of a unit for files that name none", () => {
    expect(dataNoteWarnings({ notes: [bare("a.tif", "'furlong'"), bare("b.tif", "'rod'"), bare("c.tif", "'rod'")] })[0]!.summary).toBe(
      "3 files with no pixel size or z-step (their length units 'furlong' and 'rod' are not ones this program reads): lengths, depths, areas, volumes and densities are in pixels and slices",
    );
    expect(dataNoteWarnings({ notes: [bare("a.tif", "")] })[0]!.summary).toBe("1 file with no pixel size or z-step: lengths, depths, areas, volumes and densities are in pixels and slices");
  });
});

describe("what the run gave a size for (r37 synthetic F1)", () => {
  const given = (file: string, size: Record<string, number>, axes: string) => ({ code: "pixel_size_given", text: `${file}: no ${axes} calibration in the file; using the size given for the run.`, size_um: size });

  it("says the z-step when only the z-step was typed, the pixel size when only y and x were, both for all three", () => {
    const z = { notes: [given("a.tif", { z: 2.5 }, "z")] };
    expect(dataNoteWarnings(z)[0]!.summary).toBe("1 file measured with the z-step given for the run");
    expect(dataNoteSentences(z)).toEqual(["One file recorded no z-step and was measured with the z-step given for the run (z 2.5 µm)."]);
    const yx = { notes: [given("a.tif", { y: 0.5, x: 0.5 }, "y/x")] };
    expect(dataNoteWarnings(yx)[0]!.summary).toBe("1 file measured with the pixel size given for the run");
    expect(dataNoteSentences(yx)).toEqual(["One file recorded no pixel size and was measured with the size given for the run (y 0.5 µm, x 0.5 µm)."]);
    const all = { notes: [given("a.tif", { z: 2, y: 0.5, x: 0.5 }, "z/y/x")] };
    expect(dataNoteWarnings(all)[0]!.summary).toBe("1 file measured with the pixel size and z-step given for the run");
    expect(dataNoteSentences(all)).toEqual(["One file recorded no pixel size or z-step and was measured with the size given for the run (z 2 µm, y 0.5 µm, x 0.5 µm)."]);
  });

  it("reads the axes of a run written before the note carried them from its text", () => {
    const old = { notes: [{ code: "pixel_size_given", text: "a.tif: no z calibration in the file; using the size given for the run (z 2.5 µm)." }, { code: "pixel_size_given", text: "b.png: using the size given for the run." }] };
    expect(dataNoteWarnings(old)[0]!.summary).toBe("2 files measured with the pixel size and z-step given for the run");
  });
});

describe("where the pixel size came from (r37 real-data N3)", () => {
  const files = (n: number) => ({ files: Array.from({ length: n }, (_, i) => `/d/f${i}.tif`) });
  const given = (file: string, size: Record<string, number>) => ({ code: "pixel_size_given", text: `${file}: no calibration in the file; using the size given for the run.`, size_um: size });

  it("is recorded without a given size, given when every file was given one, mixed when some were", () => {
    expect(pixelSizeSource({ files_read: files(2), notes: [] })).toBe("recorded");
    expect(pixelSizeSource({ files_read: files(2), notes: [given("f0.tif", { y: 1, x: 1 }), given("f1.tif", { y: 1, x: 1 })] })).toBe("given");
    expect(pixelSizeSource({ files_read: files(2), notes: [given("f0.tif", { y: 1, x: 1 })] })).toBe("mixed");
  });

  it("leaves the pixel size recorded when only the z-step was given", () => {
    expect(pixelSizeSource({ files_read: files(1), notes: [given("f0.tif", { z: 2.5 })] })).toBe("recorded");
  });
});
