import { useAnalyze } from "@/features/analyze/analyzeStore";
import { experimentSeed, exploreTune, seedsExplore, tuneKey, tuneToTake } from "./useExperimentSetup";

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

describe("an experiment's settings taken to Explore with a stack opened from its tile", () => {
  it("are what it chose for its analysis, less the blank, which is Explore's own choice", () => {
    expect(experimentSeed({ analysisId: "quant3d", overrides: { quant3d: { preset: "dense_nuclei", threshold_scale: 1, blank: "/b.tif" }, depth: { channel: 1 } } })).toEqual({
      analysis: "quant3d",
      settings: { preset: "dense_nuclei", threshold_scale: 1 },
    });
  });

  it("are nothing where it chose no setting, or no analysis", () => {
    expect(experimentSeed({ analysisId: "quant3d", overrides: { quant3d: {} } })).toBeNull();
    expect(experimentSeed({ analysisId: "quant3d", overrides: { quant3d: { blank: null } } })).toBeNull();
    expect(experimentSeed({ analysisId: null, overrides: {} })).toBeNull();
    expect(experimentSeed(null)).toBeNull();
  });

  // Explore then starts from them, so a change made there is made to them, and a tune taken back carries them
  it("replace what Explore had tuned of that analysis and leave another analysis shown as it is", () => {
    useAnalyze.setState({ analysis: "depth", owner: "/data/Set A", values: { depth: { channel: 0 }, quant3d: { threshold: "li" } }, changed: { depth: true, quant3d: true }, seeded: {} });
    useAnalyze.getState().seed("depth", { channel: 1 });
    const now = useAnalyze.getState();
    expect(now.seeded).toEqual({ depth: { channel: 1 } });
    expect(now.values).toEqual({ quant3d: { threshold: "li" } });
    expect(now.changed).toEqual({ quant3d: true });
    expect(now.owner).toBe("/data/Set A");
    // Explore holds no values of its own for it now, so it is no tune: the experiment's settings stay as chosen
    expect(tuneToTake(exploreTune("/data/Set A/s1.tif"), useAnalyze.getState().values.depth !== undefined, null, false)).toBeNull();
  });

  it("switch Explore to the experiment's analysis, as a run's does, to be settled for the dataset", () => {
    useAnalyze.setState({ analysis: "depth", owner: "/data/Set A", claim: false, values: {}, changed: {}, seeded: {} });
    useAnalyze.getState().seed("quant3d", { preset: "dense_nuclei" });
    expect(useAnalyze.getState()).toMatchObject({ analysis: "quant3d", owner: null, claim: true });
    useAnalyze.getState().settleAnalysis("/data/Set A", null);
    expect(useAnalyze.getState()).toMatchObject({ analysis: "quant3d", owner: "/data/Set A", claim: false, seeded: { quant3d: { preset: "dense_nuclei" } } });
  });

  it("are dropped with the other settings when another dataset is settled", () => {
    useAnalyze.setState({ analysis: "depth", owner: "/data/Set A", claim: false, chosenFor: {}, values: {}, changed: {}, seeded: { depth: { channel: 1 } } });
    useAnalyze.getState().settleAnalysis("/data/Set B", "quant3d");
    expect(useAnalyze.getState().seeded).toEqual({});
  });
});

describe("leaving Experiment seeds Explore", () => {
  it("for Explore, with a stack open, of the experiment's dataset", () => {
    expect(seedsExplore("/", "/data/Set A/s1.tif", false)).toBe(true);
  });

  it("not for another place, no stack open, or a stack of another dataset than the experiment's", () => {
    expect(seedsExplore("/results", "/data/Set A/s1.tif", false)).toBe(false);
    expect(seedsExplore("/experiment", "/data/Set A/s1.tif", false)).toBe(false);
    expect(seedsExplore("/", null, false)).toBe(false);
    expect(seedsExplore("/", "/data/Set B/s1.tif", true)).toBe(false);
  });

  it("is a seed already held: left as it is, so nothing downstream is asked again", () => {
    useAnalyze.setState({ analysis: "quant3d", owner: "/data/Set A", values: {}, changed: {}, seeded: { quant3d: { preset: "dense_nuclei" } } });
    const before = useAnalyze.getState();
    useAnalyze.getState().seed("quant3d", { preset: "dense_nuclei" });
    expect(useAnalyze.getState()).toBe(before);
  });
});
