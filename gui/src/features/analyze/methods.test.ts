import type { Analysis, Param } from "@/api/types";
import { defaultValues } from "@/components";
import { methodsSentence, type MethodsContext } from "./methods";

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

const ctx: MethodsContext = { channelName: (i) => ["FITC", "TRITC"][i], blankName: "control.oib", version: "0.9.1" };

describe("methodsSentence", () => {
  it("states every domains setting with its unit", () => {
    const a = { id: "domains", title: "Find rounded structures", params: [] } as unknown as Analysis;
    const text = methodsSentence(a, { channel: 0, surface: "detect", enrich: 1.3, n_sigma: 3, min_diameter_um: 10, min_signal_fraction: 0.25, background_sigma_um: 120, split_min_distance_um: 15 }, ctx);
    expect(text).toContain("FluoroStats 0.9.1");
    expect(text).toContain("channel 0 (FITC)");
    expect(text).toContain("blank (no-dye) stack (control.oib)");
    expect(text).toContain("detected automatically");
    expect(text).toContain("1.3× brighter");
    expect(text).toContain("3 σ");
    expect(text).toContain("at least 10 µm");
    expect(text).toContain("25 % of its peak");
    expect(text).toContain("120 µm");
    expect(text).toContain("15 µm");
    expect(text).toContain("50 µm or more");
  });

  it("states depth settings and says when there is no blank", () => {
    const a = { id: "depth", title: "Dye penetration with depth", params: [] } as unknown as Analysis;
    const text = methodsSentence(a, { channel: 1, surface: "first_slice", n_surface: 3, reducer: "median" }, { ...ctx, blankName: null });
    expect(text).toContain("median intensity");
    expect(text).toContain("channel 1 (TRITC)");
    expect(text).toContain("without blank subtraction");
    expect(text).toContain("first slice as the gel surface");
    expect(text).toContain("top 3 slices");
    expect(text).toContain("R² below 0.85");
  });

  it("describes quant3d steps, the skeleton only when measured", () => {
    const params = [param({ name: "threshold", kind: "choice", choice_labels: { otsu: "Otsu (most stacks)" } })];
    const a = { id: "quant3d", title: "3D network and coverage", params } as unknown as Analysis;
    const v = { channel: null, sigma: 1, bg_radius: 0, threshold: "otsu", threshold_scale: 0.9, opening: "ball", min_size: 64, no_skeleton: false, prune: false, min_branch_length: 5 };
    const off = methodsSentence(a, v, ctx);
    expect(off).toContain("the green (or F-actin) channel");
    expect(off).toContain("otsu method scaled by 0.9");
    expect(off).not.toContain("rolling radius");
    expect(off).not.toContain("skeleton");
    expect(off).toMatch(/Volume fraction, connectivity and coverage uniformity/);
    const on = methodsSentence(a, { ...v, bg_radius: 25, no_skeleton: true, prune: true }, ctx);
    expect(on).toContain("rolling radius 25 px");
    expect(on).toContain("network skeleton (spurs shorter than 5 µm pruned)");
  });

  it("lists the settings of analyses without a dedicated sentence", () => {
    const params = [
      param({ name: "live_channel", label: "Live channel", kind: "channel" }),
      param({ name: "method", label: "Signal threshold", kind: "choice", default: "otsu", choice_labels: { otsu: "Otsu (most stacks)" } }),
      param({ name: "min_size", label: "Ignore specks smaller than", kind: "integer", default: 20, unit: "px" }),
    ];
    const a = { id: "viability", title: "Live/Dead viability", params } as unknown as Analysis;
    expect(methodsSentence(a, defaultValues(params), ctx)).toBe(
      "Live/Dead viability was measured in FluoroStats 0.9.1 with live channel detected automatically; signal threshold otsu; ignore specks smaller than 20 px.",
    );
  });
});
