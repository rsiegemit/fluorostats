// The dense-nuclei options in Methods and the Record: each said when used, nothing when off.

import { describe, expect, it } from "vitest";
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
    const off = methodsParagraph({ ...quant3d, attenuation_correction: "none", local_block_um: 0, split_seeds: "distance", seed_sigma_um: 3, seed_h: 0.1 });
    expect(off).not.toMatch(/depth|local mean|Laplacian|h-maxima|Objects were counted/);
  });

  it("describe the depth correction by its reference slice, before the smoothing", () => {
    const depth = methodsParagraph({ ...quant3d, attenuation_correction: "max" });
    expect(depth).toContain("Stacks were corrected for signal lost with depth (every z-slice scaled so that its mean intensity matched that of the brightest slice), smoothed");
    expect(methodsParagraph({ ...quant3d, attenuation_correction: "mean" })).toContain("matched the mean over all slices");
    expect(methodsParagraph({ ...quant3d, sigma: 0, attenuation_correction: "first" })).toContain("matched that of the first slice) and segmented");
  });

  it("describe the local threshold in µm, per voxel or pixel", () => {
    expect(methodsParagraph({ ...quant3d, local_block_um: 15 })).toContain("a voxel counting as signal only if it was also above the local mean over a block about 15 µm across");
    expect(methodsParagraph({ ...quant3d, tool: "quant2d", local_block_um: 15 })).toContain("a pixel counting as signal only if");
    const seg = { method: "otsu", local_block_um: 20 };
    const viability = { tool: "viability", resolved: { live_channel: 0, dead_channel: 1, seg, count_method: "all", groups: [{ name: "Day 1", stacks: [{}] }] }, _environment: env };
    expect(methodsParagraph(viability)).toContain("a pixel counting as signal only if it was also above the local mean over a block about 20 µm across");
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
});

describe("Count objects in the Record agrees with Methods", () => {
  const record = (config: Record<string, unknown>) => readRecord({ ...quant3d, count_objects: false, ...config })!;
  const counted = (config: Record<string, unknown>) => record(config).settings.find((s) => s.key === "count_objects")?.value;
  const said = (config: Record<string, unknown>) => /Objects were counted/.test(methodsParagraph({ ...quant3d, count_objects: false, ...config }));

  it("says On, and why, when a split or a measure counted the objects with the switch off", () => {
    for (const config of [{ split_seeds: "log" }, { split_seeds: "hmax" }, { split_min_distance_um: 4 }, { object_spacing: true }, { object_shape: true }, { exclude_border_objects: true }, { radial_centre: "image" }, { associate_channel: 1 }]) {
      expect(counted(config), JSON.stringify(config)).toBe("On (counted by another setting)");
      expect(said(config), JSON.stringify(config)).toBe(true);
    }
  });

  it("says Off when nothing counted them, and On when the switch is on", () => {
    expect(counted({})).toBe("Off");
    expect(counted({ split_seeds: "distance", split_min_distance_um: 0, radial_centre: "off" })).toBe("Off");
    expect(said({})).toBe(false);
    expect(counted({ count_objects: true, split_seeds: "log" })).toBe("On");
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
