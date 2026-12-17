// Settings given in µm on files with no size along an axis they read (r40 NL-A to NL-D, HV-B): the
// size limit said as applied, one note per run in the form's words, the preset's provenance kept in µm.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { methodsParagraph } from "./analyses";
import { dataNoteSentences, dataNoteWarnings, recordNoteLines } from "./dataNotes";
import { takeSettingLabels } from "./flagWords";
import { setPixelUnits } from "./metrics";
import { scalesSentence } from "./methodsScales";
import { readRecord } from "./record";

const env = { python: "3.13.5", packages: { fluorostats: "0.11.0" } };
const files = ["Ctrl/c1.ome.tif", "Ctrl/c2.ome.tif"];
const params = [
  { name: "bg_radius_um", label: "Background correction radius", kind: "number", unit: "µm" },
  { name: "min_size_um3", label: "Ignore specks smaller than (volume)", kind: "number", unit: "µm³" },
  { name: "min_size_um2", label: "Ignore specks smaller than (area)", kind: "number", unit: "µm²" },
  { name: "split_min_distance_um", label: "Split touching objects", kind: "number", unit: "µm" },
  { name: "split_seeds", label: "Split from", kind: "choice", choice_labels: { distance: "Shape" } },
];
const SET = ["bg_radius_um", "min_size_um3", "split_min_distance_um"];

/** A quant3d run of the two files, each with no size on `missing` and its µm settings noted as the engine notes them. */
function run(missing: string[], size: Record<string, number>, settings = SET) {
  const notes = files.flatMap((f) => [
    { code: "uncalibrated", axes: missing, text: `${f}: no ${missing.join("/")} calibration found in the file.` },
    { code: "um_in_pixels", settings, axes: missing.filter((a) => a !== "z" || settings.some((k) => k !== "bg_radius_um")), ...size, text: `${f}: the file has no pixel size, so --bg-radius-um were measured with 1 µm per pixel assumed.` },
  ]);
  return { tool: "quant3d", status: "complete", threshold: "consensus", min_size: 64, sigma: 0, bg_radius: 0, bg_radius_um: 8, min_size_um3: 50, split_min_distance_um: 1, split_seeds: "distance", files_read: { files: files.map((f) => `/d/${f}`) }, notes, _environment: env };
}

beforeEach(() => takeSettingLabels([{ params: params.map((p) => ({ ...p, group: null })) }]));
afterEach(() => {
  takeSettingLabels([]);
  setPixelUnits(false);
});

describe("a stack with only its z-step (r40 NL-A)", () => {
  const zOnly = run(["y", "x"], { size_um3: 50, size_voxels: 25 });

  it("says in Methods the size limit it applied, 25 voxels, never 50", () => {
    const text = methodsParagraph(zOnly);
    expect(text).toContain("objects smaller than 25 voxels were removed");
    expect(text).not.toContain("50 voxels");
    expect(text).toContain(
      "In two files with no pixel size, the settings given in µm (“Background correction radius”, “Ignore specks smaller than (volume)” and “Split touching objects”) were applied with 1 µm per pixel assumed, not measured in the sample; the 50 µm³ size limit came to 25 voxels.",
    );
  });

  it("shows the volume limit as given in the Record, whatever unit the run is shown in", () => {
    setPixelUnits(true);
    const row = readRecord(zOnly, [{ id: "quant3d", params } as unknown as Analysis])!.settings.find((s) => s.key === "min_size_um3");
    expect(row?.value).toBe("50 µm³");
  });
});

describe("a stack with only its pixel size (r40 NL-A)", () => {
  const xyOnly = run(["z"], { size_um3: 50, size_voxels: 313 }, ["min_size_um3", "split_min_distance_um"]);

  it("names the z-step it assumed, with the voxels the limit came to", () => {
    const text = methodsParagraph(xyOnly);
    expect(text).toContain("objects smaller than 313 voxels were removed");
    expect(text).toContain("In two files with no z-step, the settings given in µm (“Ignore specks smaller than (volume)” and “Split touching objects”) were applied with 1 µm per slice assumed, not measured in the sample; the 50 µm³ size limit came to 313 voxels.");
  });

  it("keeps the limit in µm³ when some file measured it in the sample", () => {
    const one = { ...xyOnly, notes: xyOnly.notes.slice(0, 2) };
    expect(methodsParagraph(one)).toContain("objects smaller than 50 µm³ were removed");
  });
});

describe("the notes on settings in µm, once per run (r40 NL-B)", () => {
  const plain2d = { ...run(["y", "x"], { size_um2: 16.4, size_voxels: 17 }, ["bg_radius_um", "min_size_um2"]), tool: "quant2d" };

  it("is one warning and one Record line in the form's words, never the option names", () => {
    const warnings = dataNoteWarnings(plain2d).filter((w) => w.summary.includes("µm per"));
    expect(warnings.map((w) => w.summary)).toEqual(["2 files with no pixel size: “Background correction radius” and “Ignore specks smaller than (area)” measured with 1 µm per pixel assumed (the 16.4 µm² size limit came to 17 px)"]);
    const lines = recordNoteLines(plain2d).filter((l) => l.includes("µm per"));
    expect(lines).toEqual([`${warnings[0]!.summary} (${files.join(" and ")}).`]);
    expect(lines[0]).not.toMatch(/bg_radius_um|min_size_um2|slice|z-step/);
  });

  it("says slices only when a file has no z-step", () => {
    const [sentence] = dataNoteSentences({ notes: [{ code: "um_in_pixels", settings: ["local_block_um"], axes: ["z", "y", "x"], text: "A/s.tif: x" }] });
    expect(sentence).toBe("In one file with no pixel size or z-step, the settings given in µm (“Local block”) were applied with 1 µm per pixel and per slice assumed, not measured in the sample.");
  });

  it("reads a note from before it named its axes as one on the pixel size", () => {
    const [sentence] = dataNoteSentences({ notes: [{ code: "um_in_pixels", settings: ["bg_radius_um"], text: "A/s.tif: x" }] });
    expect(sentence).toContain("with no pixel size, the settings given in µm (“Background correction radius”) were applied with 1 µm per pixel assumed");
  });
});

describe("the preset's provenance on uncalibrated files (r40 NL-C)", () => {
  const derived = "the 2D size limit is the central cross-section of a sphere of the 3D limit's volume (50 µm³ gives 16.4 µm²), and the other values are the 3D ones (the best split distance, 0.5 µm, raised the mean F1 by 0.02)";
  const preset = { label: "Dense nuclei (spheroids)", settings: { bg_radius_um: 8, min_size_um2: 16.4, split_min_distance_um: 1 }, evidence: "chosen on the training volumes", summary: "", derived };
  const catalog = [{ id: "quant2d", params, tested_metrics: [], presets: { dense_nuclei: preset } }] as unknown as Analysis[];
  const plain2d = { ...run(["y", "x"], { size_um2: 16.4, size_voxels: 17 }, ["bg_radius_um", "min_size_um2", "split_min_distance_um"]), tool: "quant2d", preset: "dense_nuclei", min_size_um2: 16.4, min_size_um3: undefined };

  it("stays in µm as derived, while what the run applied is said in pixels", () => {
    setPixelUnits(true); // as the run's view holds it
    const text = methodsParagraph(plain2d, catalog);
    expect(text).toContain("preset (background correction radius 8 µm, ignore specks smaller than (area) 16.4 µm² and split touching objects 1 µm), chosen on the training volumes.");
    expect(text).toContain("(50 µm³ gives 16.4 µm²)");
    expect(text).toContain("the best split distance, 0.5 µm,");
    expect(text).toContain("white top-hat, radius 8 px in-plane");
    expect(text).toContain("objects smaller than 17 pixels were removed");
    expect(text).toContain("were applied with 1 µm per pixel assumed, not measured in the sample; the 16.4 µm² size limit came to 17 px.");
  });
});

describe("a size limit in µm³ in place of the one in voxels (r40 app-real M1, L-a, L-c)", () => {
  it("is never said to be set in pixels", () => {
    const at = "2 pixel sizes (0.5–1 µm)";
    expect(scalesSentence(at, { sigma: 0, min_size: 64, min_size_um3: 50 }, true)).toBe("");
    expect(scalesSentence(at, { min_size: 64, min_size_um2: 16.4, bg_radius: 0, bg_radius_um: 8 }, false)).toBe("");
    expect(scalesSentence(at, { min_size: 64 }, true)).toContain("the minimum object size is set in pixels and voxels");
  });

  it("is the only size row of the Record", () => {
    const keys = readRecord({ tool: "quant3d", _environment: env, min_size: 64, min_size_um3: 50 })!.settings.map((s) => s.key);
    expect(keys).toContain("min_size_um3");
    expect(keys).not.toContain("min_size");
    expect(readRecord({ tool: "quant3d", _environment: env, min_size: 64, min_size_um3: 0 })!.settings.map((s) => s.key)).toContain("min_size");
  });

  it("leaves the shape split's seeds out of the preset's values, which Methods says as a watershed", () => {
    const preset = { label: "Dense nuclei (spheroids)", settings: { split_min_distance_um: 1, split_seeds: "distance" }, evidence: "chosen on the training volumes", summary: "" };
    const catalog = [{ id: "quant3d", params, tested_metrics: [], presets: { dense_nuclei: preset } }] as unknown as Analysis[];
    const text = methodsParagraph({ ...run(["y", "x"], {}), preset: "dense_nuclei" }, catalog);
    expect(text).toContain("preset (split touching objects 1 µm), chosen on the training volumes.");
    expect(text).not.toMatch(/split from/i);
  });
});

describe("Split from with splitting off (r40 NL-D)", () => {
  const keys = (config: Record<string, unknown>) => readRecord({ tool: "quant2d", _environment: env, ...config })!.settings.map((s) => s.key);
  it("is not listed when nothing was split, and is when a split ran", () => {
    expect(keys({ split_min_distance_um: 0, split_seeds: "distance" })).not.toContain("split_seeds");
    expect(keys({ split_min_distance_um: 2, split_seeds: "distance" })).toContain("split_seeds");
    expect(keys({ split_min_distance_um: 0, split_seeds: "log" })).toContain("split_seeds");
  });
});

describe("Live/Dead's size limit in µm on stacks with no pixel size (r41 HV-C)", () => {
  const note = (f: string) => ({ code: "um_in_pixels", settings: ["min_diameter_um"], axes: ["y", "x"], diameter_um: 6.8, size_px: 32, text: `${f}: the file has no pixel size, so seg.min_diameter_um was measured with 1 µm per pixel assumed.` });
  const run = (notes: object[]) => ({ tool: "viability", resolved: { live_channel: 0, dead_channel: 1, seg: { method: "otsu", min_diameter_um: 6.8 }, count_method: "all", groups: [{ name: "Day 1", stacks: [{}, {}] }] }, files_read: { stacks: files.map((f) => `/d/${f}`) }, notes, _environment: env });
  it("is in the note, said as replaced by the default pixels, and Methods says the pixels applied", () => {
    const both = run(files.map(note));
    // replaced, never also "measured with 1 µm per pixel" (r42 HV-E)
    expect(dataNoteWarnings(both).map((w) => w.summary)).toContain("2 files with no pixel size: the 6.8 µm size limit was replaced by the default of 32 px");
    const block = run(files.map((f) => ({ ...note(f), settings: ["local_block_um", "min_diameter_um"] })));
    expect(dataNoteWarnings(block).map((w) => w.summary)).toContain("2 files with no pixel size: “Local block” measured with 1 µm per pixel assumed; the 6.8 µm size limit was replaced by the default of 32 px");
    expect(dataNoteSentences(block)).toContain("In two files with no pixel size, the settings given in µm (“Local block”) were applied with 1 µm per pixel assumed, not measured in the sample; the 6.8 µm size limit was replaced by the default of 32 px.");
    // the Record's row says the pixels the run applied, never "6.8 px" (r42 HV-D)
    setPixelUnits(true);
    expect(readRecord(both)!.settings.find((s) => s.key === "seg.min_diameter_um")?.value).toBe("32 px (the default for stacks with no pixel size)");
    expect(readRecord(run([note(files[0]!)]))!.settings.find((s) => s.key === "seg.min_diameter_um")?.value).not.toMatch(/default/);
    const text = methodsParagraph(both);
    expect(text).toContain("removing objects below 32 pixels (the default for stacks with no pixel size)");
    expect(text).not.toContain("converted to pixels at each");
    // a stack with a pixel size among them measured the limit in the sample: said as converted
    expect(methodsParagraph(run([note(files[0]!)]))).toContain("removing objects smaller than a disk 6.8 µm across (converted to pixels at each stack's pixel size)");
  });
});

describe("a size limit given in µm that removed most of the signal (r40 HV-B)", () => {
  const limit = (fields: Record<string, number>) => ({ notes: [{ code: "size_limit", min_size_px: 40, ...fields, text: "A/s.tif: objects under 40 px were dropped." }] });
  it("says the limit in the sample, never counted in pixels", () => {
    expect(dataNoteSentences(limit({ across_um: 6.8 }))).toEqual(["In one file, the minimum object size (6.8 µm across) removed most of the segmented signal, which there lay in pieces smaller than that."]);
    expect(dataNoteWarnings(limit({ size_um3: 50 }))[0]!.summary).toBe("1 file where the size limit (50 µm³) dropped most of the signal");
    expect(dataNoteSentences(limit({}))[0]).toContain("counted in pixels, not micrometres");
  });
});
