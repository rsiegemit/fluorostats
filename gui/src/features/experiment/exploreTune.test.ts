import { useAnalyze } from "@/features/analyze/analyzeStore";
import { exploreTune } from "./useExperimentSetup";

beforeEach(() => useAnalyze.setState({ analysis: "depth", owner: "/data/Set A", claim: false, chosenFor: {}, values: { depth: { channel: 0 } }, blanks: {}, fromRun: null }));

describe("exploreTune", () => {
  it("is Explore's analysis and settings for a stack of the dataset they were settled on", () => {
    expect(exploreTune("/data/Set A/cond 1/s1.tif")).toEqual({ analysis: "depth", settings: { channel: 0 }, stackPath: "/data/Set A/cond 1/s1.tif" });
  });

  it("is nothing for a stack of another dataset, whose analysis Explore has not settled", () => {
    expect(exploreTune("/data/Set B/s1.tif")).toBeNull();
    expect(exploreTune("/data/Set AB/s1.tif")).toBeNull();
  });

  it("is a run's analysis while it waits for its dataset", () => {
    useAnalyze.setState({ owner: null, claim: true });
    expect(exploreTune("/data/Set B/s1.tif")?.analysis).toBe("depth");
  });
});
