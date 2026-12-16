// r15 desktop M1: in a run of uncalibrated stacks, every depth window the run tested reads in pixels and stays on the
// board, never "Normalised AUC (µm), 0–15 px" offered as untested under the further measures.
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setPixelUnits } from "@/lib/metrics";
import type { Table } from "@/api/types";
import { boardMetrics, chartableMetrics, columnSpec, contrastLabel } from "../summaryModel";
import { useChosenMetrics } from "./useChosenMetrics";

afterEach(() => {
  setPixelUnits(false);
  localStorage.clear();
});

const WINDOWS = ["auc_normalized_0_15um", "auc_normalized_0_20um", "auc_normalized_full"];
const table: Table = { columns: ["group", "stack", ...WINDOWS], rows: [["A", "a1", 1, 2, 3], ["B", "b1", 4, 5, 6]], truncated: false };

describe("a depth window measured in pixels", () => {
  it("names its unit in pixels like the full depth does", () => {
    setPixelUnits(true);
    expect(columnSpec("depth", "auc_normalized_0_15um")).toMatchObject({ label: "Normalised AUC, 0–15 px", unit: "px" });
    expect(chartableMetrics("depth", table).map((m) => m.unit)).toEqual(["px", "px", "px"]);
    expect(contrastLabel({ metric: "auc_normalized", window: "0_20um" }, chartableMetrics("depth", table))).toBe("Normalised AUC, 0–20 px");
  });

  it("is on the board with every window of its run after another run's windows were chosen", () => {
    setPixelUnits(true);
    const all = chartableMetrics("depth", table);
    const usual = boardMetrics("depth", table.columns, null, undefined);
    // a calibrated run's board, one of its windows taken off
    const earlier = ["auc_normalized_0_50um", "auc_normalized_0_100um", "auc_normalized_full"].map((c) => columnSpec("depth", c));
    const before = renderHook(() => useChosenMetrics("depth", earlier, earlier));
    act(() => before.result.current.toggle("auc_normalized_0_50um", false));
    const { result } = renderHook(() => useChosenMetrics("depth", all, usual));
    expect(result.current.shown.map((m) => m.column)).toEqual(WINDOWS);
  });

  it("stays off the board when the user took it off", () => {
    const all = chartableMetrics("depth", table);
    const { result, rerender } = renderHook(() => useChosenMetrics("depth", all, all));
    act(() => result.current.toggle("auc_normalized_0_15um", false));
    rerender();
    expect(result.current.shown.map((m) => m.column)).toEqual(["auc_normalized_0_20um", "auc_normalized_full"]);
    const again = renderHook(() => useChosenMetrics("depth", all, all));
    expect(again.result.current.shown.map((m) => m.column)).toEqual(["auc_normalized_0_20um", "auc_normalized_full"]);
  });

  it("stays off the board under a choice saved before the board remembered what it offered", () => {
    localStorage.setItem("fluorostats.summary.measures.depth", JSON.stringify(["auc_normalized_full"]));
    const all = chartableMetrics("depth", table);
    const { result } = renderHook(() => useChosenMetrics("depth", all, all));
    expect(result.current.shown.map((m) => m.column)).toEqual(["auc_normalized_full"]);
  });
});
