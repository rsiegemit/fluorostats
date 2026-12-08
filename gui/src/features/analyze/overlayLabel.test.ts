import { overlayLabel } from "./overlayLabel";

describe("overlayLabel", () => {
  it("names rounded structures with their brightness and size settings", () => {
    expect(overlayLabel({ kind: "domains", body: { params: { enrich: 1.5, min_diameter_um: 20, n_sigma: 3 } } })).toBe("Rounded structures (1.5×, ≥ 20 µm)");
    expect(overlayLabel({ kind: "domains", body: { params: {} } })).toBe("Rounded structures");
  });

  it("names segmented signal with its threshold rule", () => {
    expect(overlayLabel({ kind: "quant3d", body: { threshold: "otsu", threshold_scale: 0.9 } })).toBe("Segmented signal (Otsu × 0.9)");
    expect(overlayLabel({ kind: "quant3d", body: { threshold: "li", threshold_scale: 1 } })).toBe("Segmented signal (Li)");
  });

  it("has no label for previews without an overlay", () => {
    expect(overlayLabel({ kind: "depth", body: {} })).toBeNull();
  });
});
