import type { Param } from "@/api/types";
import { overlayLabel } from "./overlayLabel";

const threshold = {
  name: "threshold",
  kind: "choice",
  choice_labels: { otsu: "Otsu (most stacks)", li: "Li (fainter structures)" },
} as unknown as Param;

describe("overlayLabel", () => {
  it("names rounded structures with their brightness and size settings", () => {
    expect(overlayLabel({ kind: "domains", body: { params: { enrich: 1.5, min_diameter_um: 20, n_sigma: 3 } } }, [])).toBe("Rounded structures (1.5×, ≥ 20 µm)");
    expect(overlayLabel({ kind: "domains", body: { params: {} } }, [])).toBe("Rounded structures");
  });

  it("names segmented signal with its threshold rule, in the settings form's words", () => {
    expect(overlayLabel({ kind: "quant3d", body: { threshold: "otsu", threshold_scale: 0.9 } }, [threshold])).toBe("Segmented signal (Otsu × 0.9)");
    expect(overlayLabel({ kind: "quant3d", body: { threshold: "li", threshold_scale: 1 } }, [threshold])).toBe("Segmented signal (Li)");
    expect(overlayLabel({ kind: "quant3d", body: { threshold: "yen" } }, [threshold])).toBe("Segmented signal (yen)");
  });

  it("has no label for previews without an overlay", () => {
    expect(overlayLabel({ kind: "depth", body: {} }, [])).toBeNull();
  });
});
