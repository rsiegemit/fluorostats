// The dense-nuclei options in Methods and the Record: each said when used, nothing when off.

import { describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import labelled from "@/test/catalogLabels.json";
import { methodsParagraph } from "./analyses";
import { readRecord, settingValue } from "./record";

const env = { python: "3.13.5", packages: { fluorostats: "0.11.0", numpy: "2.4.6" } };
const quant3d = {
  tool: "quant3d",
  status: "complete",
  input_dir: "/d/B",
  output_dir: "/out",
  condition_from: "parent",
  threshold: "otsu",
  threshold_scale: 0.9,
  min_size: 64,
  sigma: 1.0,
  bg_radius: 0,
  files_read: { files: ["/d/B/b1.tif", "/d/B/b2.tif"], output_dir: "/out" },
  _environment: env,
};

describe("the dense-nuclei options in Methods", () => {
  it("say nothing when off", () => {
    const off = methodsParagraph({ ...quant3d, attenuation_correction: "none", local_block_um: 0, split_seeds: "distance", seed_sigma_um: 3, seed_h: 0.1, split_flood: "distance", split_core_fraction: 0.3, extent_local_otsu_um: 3, object_opening: "none", z_trim: 0 });
    expect(off).not.toMatch(/depth|local mean|Laplacian|h-maxima|Objects were counted|redrawn|Otsu threshold of its|opened in-plane|cleared of its z-slices/);
  });

  it("describe the objects redrawn from their cores, opened in-plane and trimmed in z, each step only when on", () => {
    const dense = { ...quant3d, split_min_distance_um: 1, split_flood: "intensity", split_core_fraction: 0.3, extent_local_otsu_um: 3, object_opening: "plane", z_trim: 0.2 };
    expect(methodsParagraph(dense)).toContain(
      "touching objects first split by a distance-transform watershed (split distance 1 µm), then each redrawn by a watershed of the negative of the signal from its core (its voxels at least 0.3 of its greatest depth from its edge), over the mask grown, for each object, by the voxels above the Otsu threshold of its bounding box widened by 3 µm, each opened in-plane with a 4-neighbour cross, then cleared of its z-slices of area under 0.2 of its largest slice's and reported as count",
    );
    // the flood alone, with no margin and no split before it: it counts the objects, and says nothing of the other steps
    const flood = methodsParagraph({ ...quant3d, split_flood: "intensity", split_core_fraction: 0.5, extent_local_otsu_um: 0, object_opening: "none", z_trim: 0 });
    expect(flood).toContain("Objects were counted as connected regions of the segmented signal, each redrawn by a watershed of the negative of the signal from its core (its voxels at least 0.5 of its greatest depth from its edge) and reported as count");
    expect(flood).not.toMatch(/Otsu threshold of its|opened in-plane|cleared of its z-slices/);
    // the core and the margin are the flood's: with objects drawn by shape they are not said, and the other steps still are
    const shape = methodsParagraph({ ...quant3d, split_flood: "distance", split_core_fraction: 0.3, extent_local_otsu_um: 3, object_opening: "plane", z_trim: 0.2 });
    expect(shape).toContain("segmented signal, each opened in-plane with a 4-neighbour cross, then cleared of its z-slices");
    expect(shape).not.toMatch(/redrawn|Otsu threshold of its/);
    expect(methodsParagraph({ ...quant3d, z_trim: 0.2 })).toContain("segmented signal, each cleared of its z-slices of area under 0.2 of its largest slice's and reported");
    // single planes: pixels, and no z-slices to trim
    expect(methodsParagraph({ ...quant3d, tool: "quant2d", split_flood: "intensity", split_core_fraction: 0.3, extent_local_otsu_um: 2 })).toContain("(its pixels at least 0.3 of its greatest depth from its edge), over the mask grown, for each object, by the pixels above the Otsu threshold of its bounding box widened by 2 µm");
  });

  it("describe the noise guard with the threshold when it was on, and nothing when off", () => {
    const guarded = methodsParagraph({ ...quant3d, noise_guard: true });
    expect(guarded).toContain("segmented with otsu thresholding scaled by 0.9, guarded against a threshold in the noise (one within half a pixel-noise level of the median");
    expect(methodsParagraph({ ...quant3d, noise_guard: false })).not.toMatch(/guard/);
  });

  it("describe the depth correction by its reference slice, before the smoothing", () => {
    const depth = methodsParagraph({ ...quant3d, attenuation_correction: "max" });
    expect(depth).toContain("Stacks were corrected for signal lost with depth (every z-slice scaled so that its mean intensity matched that of the brightest slice), smoothed");
    expect(methodsParagraph({ ...quant3d, attenuation_correction: "mean" })).toContain("matched the mean over all slices");
    expect(methodsParagraph({ ...quant3d, sigma: 0, attenuation_correction: "first" })).toContain("matched that of the first slice) and segmented");
  });

  it("describe the local threshold in µm, per voxel or pixel", () => {
    expect(methodsParagraph({ ...quant3d, local_block_um: 15 })).toContain("a voxel counting as signal only if it was also above the Gaussian-weighted local mean over a block about 15 µm across");
    expect(methodsParagraph({ ...quant3d, tool: "quant2d", local_block_um: 15 })).toContain("a pixel counting as signal only if");
    const seg = { method: "otsu", local_block_um: 20 };
    const viability = { tool: "viability", resolved: { live_channel: 0, dead_channel: 1, seg, count_method: "all", groups: [{ name: "Day 1", stacks: [{}] }] }, _environment: env };
    expect(methodsParagraph(viability)).toContain("a pixel counting as signal only if it was also above the Gaussian-weighted local mean over a block about 20 µm across");
    const plain = { ...viability, resolved: { ...viability.resolved, seg: { ...seg, local_block_um: 0 } } };
    expect(methodsParagraph(plain)).not.toContain("local mean");
  });

  it("describe intensity seeds, which count objects, in place of the distance split", () => {
    const log = methodsParagraph({ ...quant3d, split_seeds: "log", seed_sigma_um: 3 });
    expect(log).toContain("Objects were counted as connected regions of the segmented signal, touching objects first split by a watershed seeded at the peaks of the scale-normalised Laplacian of Gaussian of the signal (σ = 3 µm)");
    const hmax = methodsParagraph({ ...quant3d, split_seeds: "hmax", seed_h: 0.05, split_min_distance_um: 4 });
    expect(hmax).toContain("seeded at the h-maxima of the signal (h = 0.05 of its 1st–99th percentile range inside the mask)");
    expect(hmax).not.toContain("distance-transform watershed");
  });
});

describe("the background radius, size limit and preset in Methods", () => {
  it("say a background radius and size limit in µm when given in µm, and the pixel ones otherwise", () => {
    const um = methodsParagraph({ ...quant3d, sigma: 0, bg_radius_um: 8, min_size_um3: 50 });
    expect(um).toContain("Stacks were background-corrected (white top-hat, radius 8 µm in-plane) and segmented");
    expect(um).toContain("objects smaller than 50 µm³ were removed");
    expect(um).not.toContain("64 voxels");
    const px = methodsParagraph({ ...quant3d, bg_radius: 12 });
    expect(px).toContain("background-corrected (white top-hat, disk radius 12 px)");
    expect(px).toContain("objects smaller than 64 voxels were removed");
    const seg = { method: "otsu", bg_radius_um: 6 };
    const viability = { tool: "viability", resolved: { live_channel: 0, dead_channel: 1, seg, count_method: "all", groups: [{ name: "Day 1", stacks: [{}] }] }, _environment: env };
    expect(methodsParagraph(viability)).toContain("after background correction (white top-hat, radius 6 µm in-plane)");
  });

  const preset = { label: "Dense nuclei (spheroids)", settings: { threshold: "consensus", bg_radius_um: 8 }, evidence: "chosen on the CellTouch MaCS training and validation volumes", summary: "" };
  const params = [
    { name: "threshold", label: "Signal threshold", kind: "choice", choice_labels: { consensus: "Consensus of methods" } },
    { name: "bg_radius_um", label: "Background correction radius", kind: "number", unit: "µm" },
  ];
  const catalog = [{ id: "quant3d", params, tested_metrics: [], presets: { dense_nuclei: preset } }] as unknown as Analysis[];

  it("name the preset, its values and where they were chosen, and what the run changed", () => {
    const run = { ...quant3d, preset: "dense_nuclei", threshold: "consensus", bg_radius_um: 8 };
    expect(methodsParagraph(run, catalog)).toContain("Settings were the Dense nuclei (spheroids) preset (signal threshold Consensus of methods and background correction radius 8 µm), chosen on the CellTouch MaCS training and validation volumes.");
    expect(methodsParagraph({ ...run, bg_radius_um: 10 }, catalog)).toContain("The run then changed background correction radius to 10 µm.");
    expect(methodsParagraph(run)).toContain("Settings were those of the dense_nuclei preset.");
    expect(methodsParagraph({ ...run, preset: "none" }, catalog)).not.toContain("preset");
  });

  it("name the refinement of the objects a preset sets in the form's words, and nothing for a step it leaves off", () => {
    const refine = { split_flood: "intensity", extent_local_otsu_um: 3, split_core_fraction: 0.3, object_opening: "plane", z_trim: 0.2 };
    const words = [
      { name: "split_flood", label: "Draw objects by", kind: "choice", choice_labels: { distance: "Shape", intensity: "Signal" } },
      { name: "extent_local_otsu_um", label: "Local threshold margin", kind: "number", unit: "µm" },
      { name: "split_core_fraction", label: "Core size", kind: "number" },
      { name: "object_opening", label: "Smooth object outlines", kind: "choice", choice_labels: { none: "Off", plane: "In each plane" } },
      { name: "z_trim", label: "Trim object tops and bottoms", kind: "number" },
    ];
    const of = (settings: object) => [{ id: "quant3d", params: words, tested_metrics: [], presets: { dense_nuclei: { ...preset, settings } } }] as unknown as Analysis[];
    const run = { ...quant3d, preset: "dense_nuclei", ...refine };
    expect(methodsParagraph(run, of(refine))).toContain("preset (draw objects by Signal, local threshold margin 3 µm, core size 0.3, smooth object outlines In each plane and trim object tops and bottoms 0.2), chosen on");
    const off = { ...refine, object_opening: "none", z_trim: 0, extent_local_otsu_um: 0 };
    const text = methodsParagraph({ ...quant3d, preset: "dense_nuclei", ...off }, of(off));
    expect(text).toContain("preset (draw objects by Signal and core size 0.3), chosen on");
    expect(text).not.toMatch(/smooth object outlines|trim object|local threshold margin/);
  });
});

describe("the 2D preset in Methods", () => {
  it("says the 2D size limit in µm² and how the 2D values were derived from the 3D ones", () => {
    const derived = "the 2D size limit is the central cross-section of a sphere of the 3D limit's volume (50 µm³ gives 16.4 µm²), and the other values are the 3D ones, applied to single planes";
    const preset = { label: "Dense nuclei (spheroids)", settings: { min_size_um2: 16.4 }, evidence: "chosen on the CellTouch MaCS training and validation volumes", summary: "", derived };
    const params = [{ name: "min_size_um2", label: "Ignore specks smaller than (area)", kind: "number", unit: "µm²" }];
    const catalog = [{ id: "quant2d", params, tested_metrics: [], presets: { dense_nuclei: preset } }] as unknown as Analysis[];
    const text = methodsParagraph({ ...quant3d, tool: "quant2d", preset: "dense_nuclei", min_size_um2: 16.4 }, catalog);
    expect(text).toContain("preset (ignore specks smaller than 16.4 µm²), chosen on the CellTouch MaCS training and validation volumes. For this analysis, the 2D size limit is the central cross-section");
    expect(text).toContain("objects smaller than 16.4 µm² were removed");
    expect(settingValue("min_size_um2", 16.4)).toBe("16.4 µm²");
  });

  // the menu's "(volume)" and "(area)" belong to the Record's table, not to a sentence of the paper
  it("never prints the menu's qualifier of the size limit", () => {
    const preset = { label: "Dense nuclei (spheroids)", settings: { min_size_um3: 50 }, evidence: "chosen on volumes", summary: "" };
    const params = [{ name: "min_size_um3", label: "Ignore specks smaller than (volume)", kind: "number", unit: "µm³" }];
    const catalog = [{ id: "quant3d", params, tested_metrics: [], presets: { dense_nuclei: preset } }] as unknown as Analysis[];
    const text = methodsParagraph({ ...quant3d, preset: "dense_nuclei", min_size_um3: 50 }, catalog);
    expect(text).toContain("(ignore specks smaller than 50 µm³)");
    expect(text).not.toMatch(/\((volume|area)\)/);
  });
});

describe("the dense-nuclei options in the Record", () => {
  it("say a local threshold of 0 is off, and give the scales in µm", () => {
    expect(settingValue("local_block_um", 0)).toBe("Off");
    expect(settingValue("local_block_um", 15)).toBe("15 µm");
    expect(settingValue("seed_sigma_um", 3)).toBe("3 µm");
  });

  const keys = (config: Record<string, unknown>) => readRecord({ ...quant3d, ...config })!.settings.map((s) => s.key);
  const sought = { split_min_distance_um: 4, seed_sigma_um: 3, seed_h: 0.1 };

  it("list only the splitting option the run's seeds read", () => {
    const shape = keys({ ...sought, split_seeds: "distance" });
    expect(shape).toContain("split_min_distance_um");
    expect(shape).not.toContain("seed_sigma_um");
    expect(shape).not.toContain("seed_h");
    const blobs = keys({ ...sought, split_seeds: "log" });
    expect(blobs).toContain("seed_sigma_um");
    expect(blobs).not.toContain("split_min_distance_um");
    expect(blobs).not.toContain("seed_h");
    const peaks = keys({ ...sought, split_seeds: "hmax" });
    expect(peaks).toContain("seed_h");
    expect(peaks).not.toContain("seed_sigma_um");
    // a record from before the seeds existed split by distance
    expect(keys({ split_min_distance_um: 4 })).toContain("split_min_distance_um");
  });

  const refined = { split_flood: "intensity", split_core_fraction: 0.3, extent_local_otsu_um: 3, object_opening: "plane", z_trim: 0.2 };
  // the catalog's labels (pinned to the server's), with the words of the two choices, which the labels fixture leaves out
  const CHOICE_WORDS: Record<string, Record<string, string>> = { split_flood: { distance: "Shape", intensity: "Signal" }, object_opening: { none: "Off", plane: "In each plane" } };
  const catalog = (labelled as unknown as Analysis[]).map((a) => ({ ...a, params: a.params.map((p) => ({ ...p, choice_labels: CHOICE_WORDS[p.name] ?? null })) }));
  const rows = (config: Record<string, unknown>) => new Map(readRecord({ ...quant3d, ...config }, catalog)!.settings.map((s) => [s.label, s.value]));

  it("list the core size and the margin only when the objects were drawn by signal", () => {
    const signal = keys(refined);
    expect(signal).toEqual(expect.arrayContaining(["split_flood", "split_core_fraction", "extent_local_otsu_um", "object_opening", "z_trim"]));
    const shape = keys({ ...refined, split_flood: "distance" });
    expect(shape).toEqual(expect.arrayContaining(["split_flood", "object_opening", "z_trim"]));
    expect(shape).not.toContain("split_core_fraction");
    expect(shape).not.toContain("extent_local_otsu_um");
    // a record from before objects were drawn by signal drew them by shape
    expect(keys({ split_core_fraction: 0.3, extent_local_otsu_um: 3 })).not.toContain("split_core_fraction");
  });

  it("say them by the catalog's words, in µm where they are lengths, and a 0 that switches a step off as Off", () => {
    const on = rows(refined);
    expect(on.get("Draw objects by")).toBe("Signal");
    expect(on.get("Core size")).toBe("0.3");
    expect(on.get("Local threshold margin")).toBe("3 µm");
    expect(on.get("Smooth object outlines")).toBe("In each plane");
    expect(on.get("Trim object tops and bottoms")).toBe("0.2");
    const off = rows({ ...refined, extent_local_otsu_um: 0, object_opening: "none", z_trim: 0 });
    expect(off.get("Local threshold margin")).toBe("Off");
    expect(off.get("Smooth object outlines")).toBe("Off");
    expect(off.get("Trim object tops and bottoms")).toBe("Off");
    expect(rows({ split_flood: "distance" }).get("Draw objects by")).toBe("Shape");
  });
});

describe("Count objects in the Record agrees with Methods", () => {
  const record = (config: Record<string, unknown>) => readRecord({ ...quant3d, count_objects: false, ...config })!;
  const counted = (config: Record<string, unknown>) => record(config).settings.find((s) => s.key === "count_objects")?.value;
  const said = (config: Record<string, unknown>) => /Objects were counted/.test(methodsParagraph({ ...quant3d, count_objects: false, ...config }));

  it("says On, and why, when a split or a measure counted the objects with the switch off", () => {
    for (const config of [{ split_seeds: "log" }, { split_seeds: "hmax" }, { split_min_distance_um: 4 }, { split_flood: "intensity" }, { object_opening: "plane" }, { z_trim: 0.2 }, { object_spacing: true }, { object_shape: true }, { exclude_border_objects: true }, { radial_centre: "image" }, { associate_channel: 1 }]) {
      expect(counted(config), JSON.stringify(config)).toMatch(/^On \(turned on by .+\)$/);
      expect(said(config), JSON.stringify(config)).toBe(true);
    }
  });

  // the reason names the setting that did it, as the Record words that setting, not "another setting"
  it("names the setting that counted them, a split before a measure", () => {
    const by = (config: Record<string, unknown>) => (counted(config) as string).replace(/^On \(turned on by (.+)\)$/, "$1");
    const label = (key: string) => record({ [key]: key === "split_seeds" ? "log" : key === "radial_centre" ? "image" : key === "split_min_distance_um" ? 4 : true }).settings.find((s) => s.key === key)!.label;
    expect(by({ split_seeds: "log" })).toBe(label("split_seeds"));
    expect(by({ split_min_distance_um: 4 })).toBe(label("split_min_distance_um"));
    expect(by({ object_spacing: true })).toBe(label("object_spacing"));
    // seeds ignore the distance, which the Record then does not list: the seeds are named
    expect(by({ split_seeds: "log", object_spacing: true, split_min_distance_um: 4 })).toBe(label("split_seeds"));
    expect(by({ object_spacing: true, split_min_distance_um: 4 })).toBe(label("split_min_distance_um"));
    expect(counted({ split_seeds: "log" })).not.toContain("another setting");
  });

  it("says Off when nothing counted them, and On when the switch is on", () => {
    expect(counted({})).toBe("Off");
    expect(counted({ split_seeds: "distance", split_min_distance_um: 0, radial_centre: "off" })).toBe("Off");
    expect(counted({ split_flood: "distance", object_opening: "none", z_trim: 0, split_core_fraction: 0.3, extent_local_otsu_um: 3 })).toBe("Off");
    expect(said({})).toBe(false);
    expect(counted({ count_objects: true, split_seeds: "log" })).toBe("On");
  });

  it("describes the spheroid's shells and bands, and says the choice was not benchmarked", () => {
    const text = methodsParagraph({ ...quant3d, spheroid_geometry: true });
    expect(text).toMatch(/five shells of equal width in distance from the outline.*five bands of equal depth below its top surface \(a documented choice, not benchmarked\)/);
  });
});

describe("the device in the Record and Methods", () => {
  const row = (config: Record<string, unknown>) => readRecord({ ...quant3d, ...config })!.settings.find((s) => s.key === "device");
  const gpu = { device: "gpu", gpu_name: "NVIDIA H100", cupy: "13.3.0", cucim: "24.10.0" };

  it("say a CPU run computed on the CPU, and add nothing to Methods", () => {
    expect(row({ device: "cpu" })).toEqual({ key: "device", label: "Computed on", value: "CPU" });
    expect(methodsParagraph({ ...quant3d, device: "cpu" })).toContain("fluorostats 0.11.0 (Python 3.13.5) on 2 z-stacks");
  });

  it("name the GPU and its libraries once, in the device's row and in Methods", () => {
    expect(row(gpu)?.value).toBe("GPU (NVIDIA H100; CuPy 13.3.0, cuCIM 24.10.0)");
    expect(readRecord({ ...quant3d, ...gpu })!.settings.map((s) => s.key)).not.toEqual(expect.arrayContaining(["gpu_name", "cupy", "cucim"]));
    expect(methodsParagraph({ ...quant3d, ...gpu })).toContain("fluorostats 0.11.0 (Python 3.13.5; computed on a GPU: NVIDIA H100; CuPy 13.3.0, cuCIM 24.10.0) on 2 z-stacks");
  });
});
