import type { Analysis, AnalysisId, Entry, Param } from "@/api/types";
import { catalogEntry } from "@/test/catalog";
import { ApiError } from "@/api/client";
import { blankCandidates, defaultBlank, resolveBlank } from "./blank";
import { previewErrorText } from "./errors";
import { buildPreviewRequest, requestKey } from "./requests";

const entry = (name: string, kind: Entry["kind"] = "volume"): Entry => ({
  name,
  path: `/data/Agar/${name}`,
  kind,
  size: 1,
  modified: 0,
  format: "oib",
  reader_missing: null,
});

/** A catalog entry as the server serves it, with the facts a request reads overridden. */
const analysis = (id: AnalysisId, uses_blank = false, previewable = true): Analysis => ({ ...catalogEntry(id), uses_blank, previewable });
const QUANT3D = analysis("quant3d");
const DOMAINS = analysis("domains", true);
const DEPTH = analysis("depth", true);

describe("buildPreviewRequest", () => {
  it("maps quant3d settings to Quant3DIn, turning the inverted skeleton switch into measure_skeleton", () => {
    const values = {
      condition_from: "parent",
      channel: null,
      threshold: "li",
      threshold_scale: 0.8,
      min_size: 10,
      sigma: 1.5,
      bg_radius: 20,
      opening: "disk",
      no_overlays: true,
      no_plots: true,
      no_skeleton: true,
      prune: true,
      min_branch_length: 3,
    };
    expect(buildPreviewRequest(QUANT3D, values, "/s.tif", "/blank.tif")).toEqual({
      kind: "quant3d",
      body: {
        path: "/s.tif",
        threshold: "li",
        threshold_scale: 0.8,
        min_size: 10,
        sigma: 1.5,
        bg_radius: 20,
        opening: "disk",
        measure_skeleton: true,
        prune: true,
        min_branch_length: 3,
      },
    });
    const off = buildPreviewRequest(QUANT3D, { ...values, no_skeleton: false, channel: 1 }, "/s.tif", null)!;
    expect(off.body.measure_skeleton).toBe(false);
    expect(off.body.channel).toBe(1);
  });

  it("maps domains settings to DomainsIn with segmentation parameters nested", () => {
    const values = { channel: 1, surface: "first_slice", enrich: 1.4, n_sigma: 3, min_signal_fraction: 0.2, min_diameter_um: 12, background_sigma_um: 150, split_min_distance_um: 10 };
    expect(buildPreviewRequest(DOMAINS, values, "/s.oib", "/control.oib")).toEqual({
      kind: "domains",
      body: {
        path: "/s.oib",
        blank: "/control.oib",
        channel: 1,
        surface: "first_slice",
        params: { enrich: 1.4, n_sigma: 3, min_signal_fraction: 0.2, min_diameter_um: 12, background_sigma_um: 150, split_min_distance_um: 10 },
      },
    });
  });

  it("sends only the settings that are set, leaving the rest to the server's defaults", () => {
    expect(buildPreviewRequest(QUANT3D, { channel: null, threshold: "", sigma: 2 }, "/s.tif", null)!.body).toEqual({ path: "/s.tif", sigma: 2 });
    expect(buildPreviewRequest(DOMAINS, {}, "/s.oib", null)!.body).toEqual({ path: "/s.oib", blank: null, params: {} });
  });

  it("sends a depth run's several blanks, to be averaged as the run did; one blank alone goes as the blank", () => {
    expect(buildPreviewRequest(DEPTH, {}, "/s.oib", "/b1.oib", ["/b1.oib", "/b2.oib"])!.body).toEqual({ path: "/s.oib", blank: "/b1.oib", blanks: ["/b1.oib", "/b2.oib"] });
    expect(buildPreviewRequest(DEPTH, {}, "/s.oib", "/b1.oib", ["/b1.oib"])!.body).toEqual({ path: "/s.oib", blank: "/b1.oib" });
    expect(buildPreviewRequest(DOMAINS, {}, "/s.oib", "/b1.oib", ["/b1.oib", "/b2.oib"])!.body).not.toHaveProperty("blanks");
  });

  it("maps depth settings to DepthIn, the AUC windows as its windows", () => {
    expect(buildPreviewRequest(DEPTH, { channel: 0, surface: "detect", n_surface: 5, reducer: "mean" }, "/s.oib", null)).toEqual({
      kind: "depth",
      body: { path: "/s.oib", blank: null, channel: 0, surface: "detect", n_surface: 5, reducer: "mean" },
    });
    expect(buildPreviewRequest(DEPTH, { channel: 0, auc_windows_um: [[0, 384], "full"] }, "/s.oib", null)!.body).toEqual({
      path: "/s.oib",
      blank: null,
      channel: 0,
      windows: [[0, 384], "full"],
    });
  });

  it("has no preview where the catalog says none", () => {
    expect(buildPreviewRequest(analysis("viability", false, false), {}, "/s", null)).toBeNull();
    expect(buildPreviewRequest(analysis("quant3d", false, false), {}, "/s", null)).toBeNull();
  });

  it("sends 2D coverage and Live/Dead previews only the fields their models take", () => {
    const quant2d = buildPreviewRequest(analysis("quant2d", false, true), { threshold: "li", no_overlays: true, auto_crop: false }, "/s", null);
    expect(quant2d).toEqual({ kind: "quant2d", body: { path: "/s", threshold: "li", auto_crop: false } });
    const viability = buildPreviewRequest(analysis("viability", false, true), { live_channel: 0, dead_channel: null, method: "li", count_method: "all" }, "/s", null);
    expect(viability).toEqual({ kind: "viability", body: { path: "/s", live_channel: 0, method: "li", count_method: "all" } });
  });

  it("gives equal keys for equal requests only", () => {
    const a = buildPreviewRequest(DEPTH, { channel: 0 }, "/s", null);
    expect(requestKey(a)).toBe(requestKey(buildPreviewRequest(DEPTH, { channel: 0 }, "/s", null)));
    expect(requestKey(a)).not.toBe(requestKey(buildPreviewRequest(DEPTH, { channel: 1 }, "/s", null)));
    expect(requestKey(null)).toBe("");
  });
});

describe("blank choice", () => {
  const entries = [entry("dextran 2.oib"), entry("dextran 1.oib"), entry("control.oib"), entry("notes.txt", "other"), entry("sub", "folder")];

  it("offers the other volume files in the folder, naturally sorted", () => {
    expect(blankCandidates(entries, "/data/Agar/dextran 1.oib").map((e) => e.name)).toEqual(["control.oib", "dextran 2.oib"]);
  });

  it("suggests a file named like a blank, and nothing otherwise", () => {
    expect(defaultBlank(blankCandidates(entries, "/x"))).toBe("/data/Agar/control.oib");
    expect(defaultBlank([entry("Blank_1.tif")])).toBe("/data/Agar/Blank_1.tif");
    expect(defaultBlank([entry("no fluo.czi")])).toBe("/data/Agar/no fluo.czi");
    expect(defaultBlank([entry("nofluo.czi")])).toBe("/data/Agar/nofluo.czi");
    expect(defaultBlank([entry("dextran 1.oib")])).toBeNull();
  });

  it("keeps the user's choice, including None, over the suggestion", () => {
    const c = blankCandidates(entries, "/x");
    expect(resolveBlank(undefined, c)).toBe("/data/Agar/control.oib");
    expect(resolveBlank(null, c)).toBeNull();
    expect(resolveBlank("/data/Agar/dextran 2.oib", c)).toBe("/data/Agar/dextran 2.oib");
  });
});

describe("previewErrorText", () => {
  it("keeps the server's message and adds a fix", () => {
    const e = previewErrorText(new ApiError(422, "blank b.tif: channel 2 is out of range"), [], ["/d/a.tif", "/d/b.tif"]);
    expect(e.message).toBe("Blank b.tif: channel 2 is out of range.");
    expect(e.fix).toMatch(/settings or the blank/);
    // without a blank, the fix names only the settings
    expect(previewErrorText(new ApiError(422, "threshold too high"), [], ["/d/a.tif", ""]).fix).toBe("Change the settings, then update the preview.");
    // a message that starts with the file's name keeps it as it is spelt
    expect(previewErrorText(new ApiError(422, "dextran 3.oib has 13 slices; 2D coverage measures 2D images"), [], ["/d/dextran 3.oib", ""])).toEqual({
      message: "dextran 3.oib has 13 slices; 2D coverage measures 2D images.",
      fix: "Choose 3D network and coverage for a z-stack, or open a single-slice image, such as a projection saved as a 2D file.",
    });
    // a field smaller than the surface's squares names the one setting that measures it (r15 ood L11)
    const SURFACE = { name: "surface", label: "Sample surface", help: "", kind: "choice", default: "detect", choices: ["detect", "first_slice"], choice_labels: { detect: "Detect automatically", first_slice: "First slice" } } as unknown as Param;
    const small = new ApiError(422, "the surface is found in squares of 32 pixels, larger than the image (12 × 12 pixels)");
    expect(previewErrorText(small, [SURFACE], ["/d/t.tif", ""]).fix).toBe("Set Sample surface to First slice, then update the preview.");
    expect(previewErrorText(new ApiError(404, "gone")).fix).toMatch(/library/);
    expect(previewErrorText(new TypeError("Failed to fetch")).message).toMatch(/did not answer/);
  });
});
