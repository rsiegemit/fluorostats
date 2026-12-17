import type { Analysis, DepthOut, Param, PreviewOut } from "@/api/types";
import { defaultValues } from "@/components";
import { methodsParagraph } from "@/lib/analyses";
import { catalogEntry } from "@/test/catalog";
import { analyzeRecord, previewChannels, type MethodsContext } from "./methods";

const param = (p: Partial<Param> & Pick<Param, "name" | "kind">): Param => ({
  label: p.name,
  help: "",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
  ...p,
});

/** The served catalog entry, its settings described by `given` where the test names them. */
const analysis = (id: Analysis["id"], given: Param[], input: Analysis["input"] = "manifest", tested: string[] = []): Analysis => {
  const served = catalogEntry(id).params.map((p) => ({ ...param({ name: p.name, kind: "number" }), ...p, ...given.find((g) => g.name === p.name) }));
  const extra = given.filter((g) => !served.some((p) => p.name === g.name));
  return { ...catalogEntry(id), title: id, params: [...served, ...extra], input, uses_blank: false, previewable: true, tested_metrics: tested };
};

const ctx: MethodsContext = { channelNames: ["FITC", "TRITC"], blank: "/d/control.oib", version: "0.9.1", result: null };

/** The Analyze panel's paragraph: its settings as a run record, through the Record's generator. */
const methods = (a: Analysis, values: Record<string, unknown>, c: MethodsContext = ctx) => methodsParagraph(analyzeRecord(a, values, c), [a]);

describe("the Analyze panel's methods", () => {
  it("describes domains settings as a finished run's record would, with the preview's grid", () => {
    const named = { enrich: "Brighter than surroundings by", min_diameter_um: "Smallest structure", min_signal_fraction: "Minimum signal fraction" };
    const a = analysis(
      "domains",
      [param({ name: "enrich", label: named.enrich, kind: "number", unit: "×" }), param({ name: "min_diameter_um", label: named.min_diameter_um, kind: "number", unit: "µm" }), param({ name: "min_signal_fraction", label: named.min_signal_fraction, kind: "number" })],
      "manifest",
      ["volume_fraction"],
    );
    const out = { id: "p", seconds: 1, scale: 2, shape: [1, 1, 1], summary: { large_diameter_um: 50 }, table: [], warnings: [] } satisfies PreviewOut;
    const text = methods(a, { channel: 0, surface: "detect", enrich: 1.3, min_diameter_um: 10, min_signal_fraction: 0.25 }, { ...ctx, result: { kind: "domains", out } });
    expect(text).toMatch(/^Regions brighter than the material around them were segmented with fluorostats 0\.9\.1 using its bright-region analysis\./);
    expect(text).toContain("Each z-stack (FITC) had the mean intensity of its condition's blank stack subtracted, its surface detected per column");
    expect(text).toContain("pooled 2× laterally");
    expect(text).toContain("Segmentation settings: brighter than surroundings by 1.3×, minimum signal fraction 0.25 and smallest structure 10 µm.");
    expect(text).toContain("Regions of 50 µm or more in equivalent diameter were counted as large.");
    // One stack, no conditions: no conditions or tests sentence.
    expect(text).not.toContain("Conditions:");
    expect(text).not.toContain("Mann–Whitney");
  });

  it("names the several blanks a preview averages as a run does, never one blank for the mean of many (r29 real-data E1)", () => {
    const a = analysis("depth", []);
    const values = { channel: 1, surface: "first_slice", n_surface: 3, reducer: "median" };
    const one = methods(a, values, ctx);
    const many = methods(a, values, { ...ctx, blank: "/d/b (1).oib", blanks: ["/d/b (1).oib", "/d/b (2).oib", "/d/b (3).oib"] });
    expect(one).toContain("the condition's blank (no-fluorophore) stack was subtracted as background");
    expect(many).toContain("the condition's blank (no-fluorophore) stacks were subtracted (replicate blanks averaged slice by slice) as background");
  });

  it("states depth settings, the server's windows and R² threshold once previewed, and a missing blank", () => {
    const a = analysis("depth", []);
    const values = { channel: 1, surface: "first_slice", n_surface: 3, reducer: "median" };
    const before = methods(a, values, { ...ctx, blank: null });
    expect(before).toContain("For each z-stack (TRITC), the median intensity of every slice was computed, with the first slice taken as the sample surface, without blank subtraction.");
    expect(before).toContain("first 3 slices");
    expect(before).not.toContain("integrated over");
    expect(before).not.toContain("R² below");
    const out = { r2_threshold: 0.8, windows: [{ label: "0_100um", title: "0–100 µm" }, { label: "full", title: "full depth" }], profile: {} } as unknown as DepthOut;
    const after = methods(a, values, { ...ctx, blank: null, result: { kind: "depth", out } });
    expect(after).toContain("integrated over 0–100 µm and full depth");
    expect(after).toContain("fits with R² below 0.8 were rejected");
    // a preview of one stack knows of no censored λ: the run's Methods says how many were, never the preview
    expect(after).not.toContain("right-censored");
  });

  it("describes quant3d steps in the form's words, the skeleton only when measured", () => {
    const params = [
      param({ name: "threshold", kind: "choice", choice_labels: { otsu: "Otsu (most images)" } }),
      param({ name: "opening", kind: "choice", choice_labels: { ball: "3D (removes structures thinner than 3 slices)" } }),
      param({ name: "no_skeleton", kind: "boolean", invert: true }),
    ];
    const a = analysis("quant3d", params, "folder");
    const v = { channel: null, sigma: 1, bg_radius: 0, threshold: "otsu", threshold_scale: 0.9, opening: "ball", min_size: 64, no_skeleton: false, prune: false, min_branch_length: 5 };
    const off = methods(a, v);
    expect(off).toContain("Stacks were smoothed (Gaussian σ = 1 px in-plane) and segmented with Otsu thresholding scaled by 0.9, cleaned by morphological opening (3D)");
    expect(off).not.toContain("background-subtracted");
    expect(off).toContain("Volume fraction, connectivity and coverage uniformity were measured per stack.");
    const on = methods(a, { ...v, bg_radius: 25, no_skeleton: true, prune: true });
    expect(on).toContain("background-corrected (white top-hat, disk radius 25 px)");
    expect(on).toContain("skeleton length and branching (spurs shorter than 5 µm pruned)");
  });

  it("says a channel the user declared a label image was not thresholded, in a folder run and a viability one", () => {
    const params = [param({ name: "threshold", kind: "choice", choice_labels: { otsu: "Otsu (most images)" } }), param({ name: "channel_is_labels", kind: "boolean" })];
    const folder = methods(analysis("quant3d", params, "folder"), { channel: null, sigma: 1, bg_radius: 0, threshold: "otsu", threshold_scale: 0.9, opening: "ball", min_size: 64, channel_is_labels: true, no_skeleton: true, prune: false, min_branch_length: 5 });
    expect(folder).toContain("The measured channel of each stack was a label image (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening.");
    expect(folder).not.toContain("Otsu thresholding");
    const switches = ["live_is_labels", "dead_is_labels"].map((name) => param({ name, kind: "boolean", group: "seg" }));
    const both = methods(analysis("viability", switches), { live_is_labels: true, dead_is_labels: true });
    expect(both).toContain("segmented as label images (each object numbered): every value above 0 was taken as signal, with no smoothing, threshold or opening");
    // Regression (r31 synthetic N38): a label channel beside a photograph is said channel by channel
    const live = methods(analysis("viability", switches), { live_is_labels: true, dead_is_labels: false });
    expect(live).toContain(", except the live channel, which was a label image (each object numbered): every value above 0 was taken as signal");
    expect(live).not.toContain("dead channel, which");
  });

  it("describes viability from the catalog's defaults", () => {
    const params = [
      param({ name: "live_channel", kind: "channel" }),
      param({ name: "method", kind: "choice", default: "otsu", choice_labels: { otsu: "Otsu (most images)" } }),
      param({ name: "min_diameter_um", kind: "number", default: 6.8, unit: "µm" }),
    ];
    const text = methods(analysis("viability", params), defaultValues(params));
    expect(text).toContain("segmented with Otsu thresholding, removing objects smaller than a disk 6.8 µm across (converted to pixels at each stack's pixel size)");
    expect(text).not.toContain("live channel");
    expect(text).not.toMatch(/reference slice|every z slice/);
  });

  it("says live and dead channels named only by a laser line are a guess, as a run does (r14 ood L5)", () => {
    const a = analysis("viability", []);
    const out = { id: "p", seconds: 0, scale: 1, summary: { imaged_as_only: { live: "488 nm", dead: "561 nm" } }, warnings: [] } as unknown as PreviewOut;
    const text = methods(a, {}, { ...ctx, channelNames: ["488 nm", "561 nm"], result: { kind: "viability", out } as never });
    expect(text).toContain("live and dead channels taken by their laser line or colour");
    expect(text).not.toContain("identified by their channel names");
  });

  it("states viability's attenuation correction when it is on, and never a per-depth measurement the preview does not make", () => {
    const params = [
      param({ name: "depth_profile", kind: "boolean", default: false }),
      param({ name: "attenuation_correction", kind: "choice", default: "off", choice_labels: { off: "Off", first: "To the first slice" } }),
    ];
    const text = methods(analysis("viability", params), { depth_profile: true, attenuation_correction: "first" });
    expect(text).toContain("matched a reference slice (to the first slice), to correct for signal lost with depth.");
    // the per-slice profile is the run's alone (the preview does not take depth_profile)
    expect(text).not.toContain("also measured in every z slice");
  });

  it("describes only what a quant3d preview ran: a run-only measure is left out, a counted object kept", () => {
    const a = analysis("quant3d", [param({ name: "count_objects", kind: "boolean", default: false }), param({ name: "texture", kind: "boolean", default: false })], "folder");
    const text = methods(a, { count_objects: true, texture: true });
    expect(text).toMatch(/object/i);
    expect(text).not.toMatch(/texture/i);
  });

  it("names the channel a preview chose itself, as a run's Methods does, and only that analysis's", () => {
    const domains = analysis("domains", []);
    const out = { id: "p", seconds: 1, scale: 1, shape: [1, 1, 1], summary: { channel_used: "1 (FITC)" }, table: [], warnings: [] } satisfies PreviewOut;
    const result: MethodsContext["result"] = { kind: "domains", out };
    const text = methodsParagraph(analyzeRecord(domains, { channel: null }, { ...ctx, result }), [domains], undefined, [], { channelsUsed: previewChannels(domains, result) });
    expect(text).toContain("Each z-stack (FITC, chosen automatically)");
    expect(previewChannels(analysis("depth", []), result)).toEqual([]);
    expect(previewChannels(domains, null)).toEqual([]);
    const profile = { profile: {}, channel_used: "0 (Ch1)" } as unknown as DepthOut;
    expect(previewChannels(analysis("depth", []), { kind: "depth", out: profile })).toEqual(["Channel 1"]);
  });
});
