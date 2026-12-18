import { useAnalyze } from "@/features/analyze/analyzeStore";
import { exploreTune, tuneKey, tuneToTake } from "./useExperimentSetup";

beforeEach(() => useAnalyze.setState({ analysis: "depth", owner: "/data/Set A", claim: false, chosenFor: {}, values: { depth: { channel: 0 } }, changed: {}, blanks: {}, fromRun: null }));

describe("exploreTune", () => {
  it("is Explore's analysis and settings for a stack of the dataset they were settled on", () => {
    expect(exploreTune("/data/Set A/cond 1/s1.tif")).toEqual({ analysis: "depth", settings: { channel: 0 }, stackPath: "/data/Set A/cond 1/s1.tif", changed: true });
  });

  it("never carries saving the objects switched off, which Explore never chose, so label images still turn it on", () => {
    useAnalyze.getState().setValues("quant3d", { threshold: "otsu", save_labels: false });
    useAnalyze.setState({ analysis: "quant3d" });
    expect(exploreTune("/data/Set A/s1.tif")?.settings).toEqual({ threshold: "otsu" });
    useAnalyze.getState().setValues("quant3d", { threshold: "otsu", save_labels: true });
    expect(exploreTune("/data/Set A/s1.tif")?.settings).toEqual({ threshold: "otsu", save_labels: true });
  });

  it("never carries the 2D shortcuts' comparison left off, so the experiment's stacks set it as a fill does (r13 walk-3 R13-4)", () => {
    useAnalyze.getState().setValues("viability", { threshold: "otsu", shortcuts_2d: false });
    useAnalyze.setState({ analysis: "viability" });
    expect(exploreTune("/data/Set A/s1.tif")?.settings).toEqual({ threshold: "otsu" });
    useAnalyze.getState().setValues("viability", { threshold: "otsu", shortcuts_2d: true });
    expect(exploreTune("/data/Set A/s1.tif")?.settings).toEqual({ threshold: "otsu", shortcuts_2d: true });
  });

  it("says the settings are unchanged once they were put back to the stack's", () => {
    useAnalyze.getState().setValues("depth", { channel: 0 }, false);
    expect(exploreTune("/data/Set A/cond 1/s1.tif")?.changed).toBe(false);
    useAnalyze.getState().setValues("depth", { channel: 1 });
    expect(exploreTune("/data/Set A/cond 1/s1.tif")?.changed).toBe(true);
  });

  it("says the settings are unchanged while none was moved", () => {
    useAnalyze.setState({ values: {} });
    expect(exploreTune("/data/Set A/cond 1/s1.tif")?.changed).toBe(false);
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

describe("tuneToTake", () => {
  const tune = { analysis: "quant3d", settings: {}, stackPath: "/data/Set A/s1.tif", changed: false } as const;

  // what an Experiment chose (a preset, the settings it filled) was replaced by Explore's empty tune on the trip to Explore and back
  it("is nothing where Explore holds no values of its own: the experiment's settings stay as chosen", () => {
    expect(tuneToTake(tune, false, null, false)).toBeNull();
  });

  it("is Explore's tune where it holds values, once: not again while it is the one taken", () => {
    const tuned = { ...tune, settings: { threshold: "otsu" }, changed: true };
    expect(tuneToTake(tuned, true, null, false)).toEqual(tuned);
    expect(tuneToTake(tuned, true, tuneKey(tuned), false)).toBeNull();
    // put back to the stack's own, Explore still holds them, and the experiment follows
    expect(tuneToTake({ ...tuned, settings: {}, changed: false }, true, tuneKey(tuned), false)?.changed).toBe(false);
  });

  it("waits as a pending run while the experiment is of another dataset and held, whatever Explore holds", () => {
    expect(tuneToTake(tune, false, null, true)).toEqual(tune);
    expect(tuneToTake(null, true, null, true)).toBeNull();
  });
});
