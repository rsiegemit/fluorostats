import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dropIndex } from "./useConditionDrag";
import { forgetKeptExperiment, tuneHolds, tuneShown, useExperimentSetup } from "./useExperimentSetup";
import { tuneContext } from "./RunPanel";
import { useApp } from "@/app/store";

afterEach(forgetKeptExperiment);

describe("the experiment being set up", () => {
  it("is kept while another workspace is shown, and back when Experiment returns", () => {
    const first = renderHook(() => useExperimentSetup());
    act(() => {
      first.result.current.dispatch({ type: "addCondition", name: "Gelatin" });
      first.result.current.setTitleEdit("Dextran in Gelatin");
      first.result.current.setAnalysisId("depth");
      first.result.current.setStarted(true);
    });
    first.unmount();

    const again = renderHook(() => useExperimentSetup());
    expect(again.result.current.draft.conditions.map((c) => c.name)).toEqual(["Gelatin"]);
    expect(again.result.current.titleEdit).toBe("Dextran in Gelatin");
    expect(again.result.current.analysisId).toBe("depth");
    expect(again.result.current.started).toBe(true);
  });

  it("continues a saved draft in the analysis and settings it was saved with, not the one shown", () => {
    const { result } = renderHook(() => useExperimentSetup());
    act(() => {
      result.current.setAnalysisId("quant3d");
      result.current.setOverrides(() => ({ quant3d: { channel: 0 } }));
    });
    const draft = { conditions: [{ id: "c1", name: "A", color: 0, blanks: [], stacks: [{ id: "s1", path: "/d/A/a1.tif", label: null, role: "primary" as const, suggestion: null }] }], folder: "/d", control: null };
    const back = { draft, started: false, analysisId: "viability" as const, overrides: { viability: { live_channel: 1, dead_channel: 0 } }, titleEdit: null, extras: {}, inputDir: null, tunedOn: null, tuneSeen: null, tuned: null, notes: [] };
    act(() => result.current.restore(back));
    expect(result.current.analysisId).toBe("viability");
    expect(result.current.overrides.viability).toEqual({ live_channel: 1, dead_channel: 0 });
    expect(result.current.started).toBe(true);
    // a draft saved before it had an analysis continues in the one shown, with its settings
    act(() => {
      result.current.setAnalysisId("quant3d");
      result.current.setOverrides(() => ({ quant3d: { channel: 0 } }));
    });
    act(() => result.current.restore({ ...back, analysisId: null, overrides: {} }));
    expect(result.current.analysisId).toBe("quant3d");
    expect(result.current.overrides.quant3d).toEqual({ channel: 0 });
  });

  it("starts empty once forgotten (as after a reload)", () => {
    const first = renderHook(() => useExperimentSetup());
    act(() => first.result.current.dispatch({ type: "addCondition" }));
    first.unmount();
    forgetKeptExperiment();
    const fresh = renderHook(() => useExperimentSetup());
    expect(fresh.result.current.draft.conditions).toEqual([]);
    expect(fresh.result.current.started).toBe(false);
  });
});

describe("an experiment from another dataset than the one open", () => {
  const fromA = { conditions: [{ id: "c1", name: "A", color: 0, blanks: [], stacks: [{ id: "s1", path: "/d/Set A/x/a1.tif", label: null, role: "primary" as const, suggestion: null }] }], folder: "/d/Set A", control: null };
  const tuneOnB = { analysis: "depth" as const, settings: { channel: 1 }, stackPath: "/d/Set B/y/b1.tif" };

  const setUp = (open: string | null) => {
    const hook = renderHook(({ o }) => useExperimentSetup(o), { initialProps: { o: open } });
    act(() => {
      hook.result.current.dispatch({ type: "load", draft: fromA });
      hook.result.current.setAnalysisId("quant3d");
    });
    act(() => useApp.getState().setPendingRun(tuneOnB));
    return hook;
  };
  afterEach(() => useApp.getState().setPendingRun(null));

  it("changes nothing while it asks which to keep", () => {
    const { result } = setUp("/d/Set B");
    expect(result.current.switchPending).toBe(true);
    expect(result.current.analysisId).toBe("quant3d");
    expect(useApp.getState().pendingRun).toEqual(tuneOnB);
  });

  it("drops the open dataset's tune when the experiment is kept, and asks no more", () => {
    const { result } = setUp("/d/Set B");
    act(() => result.current.keepThisOne());
    expect(result.current.switchPending).toBe(false);
    expect(result.current.analysisId).toBe("quant3d");
    expect(useApp.getState().pendingRun).toBeNull();
  });

  it("takes the tune once the experiment is started from the open dataset", () => {
    const { result } = setUp("/d/Set B");
    act(() => result.current.dispatch({ type: "load", draft: { ...fromA, folder: "/d/Set B", conditions: [{ ...fromA.conditions[0]!, stacks: [{ ...fromA.conditions[0]!.stacks[0]!, path: "/d/Set B/y/b1.tif" }] }] } }));
    expect(result.current.switchPending).toBe(false);
    expect(result.current.analysisId).toBe("depth");
    expect(result.current.tunedOn).toBe("/d/Set B/y/b1.tif");
  });

  it("takes a tune at once when the experiment is of the open dataset", () => {
    const { result } = setUp("/d/Set A");
    expect(result.current.switchPending).toBe(false);
    expect(result.current.analysisId).toBe("depth");
  });
});

describe("a tune whose settings are the stack's own", () => {
  afterEach(() => useApp.getState().setPendingRun(null));

  it("takes its analysis and settings without saying they were tuned in Explore", () => {
    const { result } = renderHook(() => useExperimentSetup());
    act(() => useApp.getState().setPendingRun({ analysis: "depth", settings: { channel: 1 }, stackPath: "/d/A/a1.tif", changed: true }));
    expect(result.current.tunedOn).toBe("/d/A/a1.tif");
    act(() => useApp.getState().setPendingRun({ analysis: "depth", settings: { channel: 0 }, stackPath: "/d/A/a1.tif", changed: false }));
    expect(result.current.analysisId).toBe("depth");
    expect(result.current.overrides.depth).toEqual({ channel: 0 });
    expect(result.current.tunedOn).toBeNull();
  });
});

describe("whether settings are still a tune", () => {
  it("holds while every setting is the tune's, the preview's blank aside", () => {
    expect(tuneHolds({ enrich: 1.5, blank: "/b" }, { enrich: 1.5 })).toBe(true);
    expect(tuneHolds({ enrich: 1.6 }, { enrich: 1.5 })).toBe(false);
    expect(tuneHolds({ enrich: 1.5, n_sigma: 3 }, { enrich: 1.5 })).toBe(false);
    expect(tuneHolds({ enrich: 1.5 }, null)).toBe(false);
  });
});

describe("the line naming Explore's tune", () => {
  it("names it for the analysis tuned alone, and not once its settings are reset", () => {
    expect(tuneShown("/d/a.tif", "depth", "depth", { channel: 1 })).toBe("/d/a.tif");
    expect(tuneShown("/d/a.tif", "depth", "viability", { live_channel: 0 })).toBeNull();
    expect(tuneShown("/d/a.tif", "depth", "depth", {})).toBeNull();
    expect(tuneShown(null, "depth", "depth", { channel: 1 })).toBeNull();
    // kept before the tune's analysis was recorded: as before
    expect(tuneShown("/d/a.tif", undefined, "quant3d", { channel: 1 })).toBe("/d/a.tif");
  });

  it("says an analysis of depth fits its ranges once stacks are added", () => {
    expect(tuneContext("/d/sample 1.tif", true, true)).toBe("As tuned on sample 1.tif in Explore; the depth ranges are fitted to the stacks once they are added.");
    expect(tuneContext("/d/sample 1.tif", false, false)).toBe("Tuned on sample 1.tif in Explore, then changed here");
  });
});

describe("dropping a dragged condition", () => {
  it("lands before the row in its top half and after it in its bottom half", () => {
    expect(dropIndex(2, 100, 80, 120)).toBe(2);
    expect(dropIndex(2, 100, 80, 150)).toBe(3);
  });
});
