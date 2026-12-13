// The blank Explore subtracted reaches Experiment's blank question even when the settings came over unchanged (r13 walk-1 M-h).

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useApp } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { blankQuestion } from "./blankQuestion";
import { useExploreBlank } from "./useExperiment";

const stacks = ["A", "B"].flatMap((c) => [`/d/${c}/s1.oib`, `/d/${c}/s2.oib`, `/d/${c}/control.oib`].map((path) => ({ path, condition: c })));

afterEach(() => {
  useApp.setState({ stackPath: null });
  useAnalyze.setState({ blanks: {} });
});

describe("useExploreBlank", () => {
  it("reads the blank chosen on the stack open in Explore when no tune was recorded", () => {
    useApp.setState({ stackPath: "/d/A/s1.oib" });
    useAnalyze.setState({ blanks: { "/d/A": "/d/A/control.oib" } });
    const { result } = renderHook(() => useExploreBlank(null));
    expect(result.current).toEqual({ folder: "/d/A", path: "/d/A/control.oib" });
    // the question then suggests the files as blanks, "Use as blanks" first
    expect(blankQuestion(stacks, true, null, result.current)?.suggestBlanks).toBe("you used control.oib as the blank in Explore");
  });

  it("prefers the stack the settings were tuned on, and gives nothing with no stack", () => {
    useApp.setState({ stackPath: "/d/B/s1.oib" });
    expect(renderHook(() => useExploreBlank("/d/A/s2.oib")).result.current?.folder).toBe("/d/A");
    useApp.setState({ stackPath: null });
    expect(renderHook(() => useExploreBlank(null)).result.current).toBeNull();
  });
});
