import { render, screen } from "@testing-library/react";
import type { DepthOut } from "@/api/types";
import type { PreviewResult } from "./usePreview";
import { PreviewResults } from "./Results";
import { SURFACE_SLICE_NOTE } from "./labels";

const out = (mode: "detect" | "first_slice"): DepthOut => ({
  seconds: 1,
  profile: { depth_um: [0, 10, 20], raw_mean: [110, 70, 46], bg_subtracted: [100, 60, 36], normalized: [1, 0.6, 0.36] },
  auc: { full: { absolute: 1000, normalized: 18.4, covered_um: 20, width_um: 20 } },
  fit: { lambda_um: 19.6, I0: 100, r_squared: 0.99, fit_ok: true },
  surface: mode === "detect" ? { surface_mode: "detect", surface_offset_um: 0, surface_censored_fraction: 1 } : { surface_mode: "first_slice", surface_offset_um: null, surface_censored_fraction: null },
  r2_threshold: 0.8,
  windows: [{ label: "full", title: "full depth" }],
  warnings: [],
});

describe("a detected surface's profile (r14 walk-6 L4)", () => {
  it("says the surface slice is left out, so a slice never goes without a word", () => {
    const { unmount } = render(<PreviewResults result={{ kind: "depth", out: out("detect") } as unknown as PreviewResult} meta={undefined} />);
    expect(screen.getByText(SURFACE_SLICE_NOTE)).toBeInTheDocument();
    unmount();
    render(<PreviewResults result={{ kind: "depth", out: out("first_slice") } as unknown as PreviewResult} meta={undefined} />);
    expect(screen.queryByText(SURFACE_SLICE_NOTE)).toBeNull();
    expect(screen.getByText("Depth is measured from the first slice of the stack.")).toBeInTheDocument();
  });
});
