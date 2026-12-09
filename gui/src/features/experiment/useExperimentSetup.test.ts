import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dropIndex } from "./useConditionDrag";
import { forgetKeptExperiment, tuneHolds, useExperimentSetup } from "./useExperimentSetup";

afterEach(forgetKeptExperiment);

describe("the experiment being set up", () => {
  it("is kept while another workspace is shown, and back when Experiment returns", () => {
    const first = renderHook(() => useExperimentSetup());
    act(() => {
      first.result.current.dispatch({ type: "addCondition", name: "GelMA" });
      first.result.current.setTitleEdit("Dextran in GelMA");
      first.result.current.setAnalysisId("depth");
      first.result.current.setStarted(true);
    });
    first.unmount();

    const again = renderHook(() => useExperimentSetup());
    expect(again.result.current.draft.conditions.map((c) => c.name)).toEqual(["GelMA"]);
    expect(again.result.current.titleEdit).toBe("Dextran in GelMA");
    expect(again.result.current.analysisId).toBe("depth");
    expect(again.result.current.started).toBe(true);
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

describe("whether settings are still a tune", () => {
  it("holds while every setting is the tune's, the preview's blank aside", () => {
    expect(tuneHolds({ enrich: 1.5, blank: "/b" }, { enrich: 1.5 })).toBe(true);
    expect(tuneHolds({ enrich: 1.6 }, { enrich: 1.5 })).toBe(false);
    expect(tuneHolds({ enrich: 1.5, n_sigma: 3 }, { enrich: 1.5 })).toBe(false);
    expect(tuneHolds({ enrich: 1.5 }, null)).toBe(false);
  });
});

describe("dropping a dragged condition", () => {
  it("lands before the row in its top half and after it in its bottom half", () => {
    expect(dropIndex(2, 100, 80, 120)).toBe(2);
    expect(dropIndex(2, 100, 80, 150)).toBe(3);
  });
});
