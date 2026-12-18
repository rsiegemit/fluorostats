import { describe, expect, it } from "vitest";
import { useAnalyze } from "./analyzeStore";

// r3 L5: the same settings seeded again in another key order dropped Explore's own values for the analysis
describe("seeding Explore with the settings it holds", () => {
  it("leaves it alone whatever order the settings come in", () => {
    const { seed } = useAnalyze.getState();
    useAnalyze.setState({ analysis: "quant3d", values: {}, seeded: {} });
    seed("quant3d", { sigma: 1, min_size: 20 });
    const before = useAnalyze.getState();
    seed("quant3d", { min_size: 20, sigma: 1 });
    expect(useAnalyze.getState()).toBe(before);
    seed("quant3d", { min_size: 30, sigma: 1 });
    expect(useAnalyze.getState().seeded.quant3d).toEqual({ min_size: 30, sigma: 1 });
  });
});
