import { describe, expect, it } from "vitest";
import { catalogEntry } from "@/test/catalog";
import { loadSettings, manifestKeys, manifestPart, previewBody } from "./settingsRequest";

const domains = catalogEntry("domains");
const depth = catalogEntry("depth");
const viability = catalogEntry("viability");
const quant3d = catalogEntry("quant3d");

describe("a preview request, from the fields the catalog says it takes", () => {
  it("sends only set settings, nesting the domain parameters", () => {
    expect(previewBody(domains, { channel: 1, surface: "", enrich: 1.4, n_sigma: undefined, blank: "/b", figures: true })).toEqual({ channel: 1, params: { enrich: 1.4 } });
  });

  it("names the few settings its request spells differently", () => {
    expect(previewBody(depth, { auc_windows_um: [[0, 100]], signal_label: "FITC", parametric: true })).toEqual({ windows: [[0, 100]] });
    // the catalog's switch is already inverted: on means measure
    expect(previewBody(quant3d, { no_skeleton: true, sigma: 1, workers: 4 })).toEqual({ measure_skeleton: true, sigma: 1 });
  });

  it("sends viability's segmentation flat, and its correction but not the per-depth tables", () => {
    expect(previewBody(viability, { method: "li", depth_profile: true, attenuation_correction: "mean" })).toEqual({ method: "li", attenuation_correction: "mean" });
    expect(previewBody(viability, { attenuation_correction: "off" })).toEqual({});
  });
});

describe("a manifest's settings, from the fields the catalog says it takes", () => {
  it("writes viability's segmentation settings under seg", () => {
    expect(manifestPart(viability, { live_channel: 0, dead_channel: null, method: "li", min_diameter_um: 5 })).toEqual({ live_channel: 0, seg: { method: "li", min_diameter_um: 5 } });
    expect(manifestPart(viability, { count_method: "all", method: "otsu", min_diameter_um: 6.8, threshold_scale: 1, opening: "ball", workers: 2 })).toEqual({
      count_method: "all",
      seg: { method: "otsu", min_diameter_um: 6.8, threshold_scale: 1, opening: "ball" },
    });
  });

  it("writes viability's depth settings only when they are on, the form's off as the manifest's absent null", () => {
    expect(manifestPart(viability, { method: "otsu", depth_profile: false, attenuation_correction: "off" })).toEqual({ seg: { method: "otsu" } });
    expect(manifestPart(viability, { method: "otsu", depth_profile: true, attenuation_correction: "first" })).toEqual({ seg: { method: "otsu" }, depth_profile: true, attenuation_correction: "first" });
    expect(manifestKeys(viability)).toEqual(expect.arrayContaining(["seg", "depth_profile", "attenuation_correction"]));
  });

  it("writes the domains run's own switches beside its nested parameters", () => {
    expect(manifestPart(domains, { channel: 0, figures: false, smooth_sigma_um: [1, 2, 2], workers: 3 })).toEqual({ channel: 0, figures: false, params: { smooth_sigma_um: [1, 2, 2] } });
    expect(manifestKeys(domains).sort()).toEqual(["channel", "channel_is_labels", "downsample_xy", "figures", "large_diameter_um", "params", "surface"]);
  });

  // owner decision 2026-12-15: a label image is asked for, so the switch reaches every request and manifest the catalog serves
  it("carries the label-image switch to a preview, a manifest's seg block and a domains manifest", () => {
    // Live/Dead asks per channel (r31 synthetic N38): a label channel beside a photograph
    expect(previewBody(viability, { method: "li", live_is_labels: true })).toEqual({ method: "li", live_is_labels: true });
    expect(manifestPart(viability, { method: "li", live_is_labels: true, dead_is_labels: false })).toEqual({ seg: { method: "li", live_is_labels: true, dead_is_labels: false } });
    expect(manifestPart(domains, { channel: 0, channel_is_labels: true })).toEqual({ channel: 0, channel_is_labels: true, params: {} });
    expect(previewBody(catalogEntry("quant2d"), { channel_is_labels: true })).toEqual({ channel_is_labels: true });
  });

  it("loads each manifest analysis's settings back as the form names them", () => {
    expect(loadSettings(domains, { channel: 1, surface: "detect", params: { enrich: 1.5, smooth_sigma_um: 5 }, figures: false, output_dir: "x" })).toEqual({ channel: 1, surface: "detect", figures: false, enrich: 1.5, smooth_sigma_um: 5 });
    expect(loadSettings(depth, { channel: 0, reducer: "median", auc_windows_um: [[0, 384]], title: "x" })).toEqual({ channel: 0, reducer: "median", auc_windows_um: [[0, 384]] });
    expect(loadSettings(viability, { dead_channel: 1, count_method: "cc", seg: { method: "li", opening: "disk", sigma: 2 } })).toEqual({ dead_channel: 1, count_method: "cc", method: "li", opening: "disk" });
    expect(loadSettings(viability, { depth_profile: true, attenuation_correction: null })).toEqual({ depth_profile: true, attenuation_correction: "off" });
    expect(loadSettings(viability, { attenuation_correction: "max", seg: "nonsense" })).toEqual({ attenuation_correction: "max" });
  });
});
