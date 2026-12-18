import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
import { openingSlice, useOpenDefaults, usePeakSlice } from "./useStackState";

// the catalog, loaded unless a test says it is still loading
const catalog = vi.hoisted(() => ({ loaded: true }));
vi.mock("@/api/hooks", () => ({ useAnalyses: () => ({ data: catalog.loaded ? [{ id: "depth", fits_windows: true }, { id: "domains" }] : undefined }) }));

const meta = (path: string): StackMeta => ({
  path,
  name: path,
  shape: [1, 5, 8, 8],
  dtype: "uint8",
  voxel_size_um: [1, 1, 1],
  voxel_size_source: "file",
  channels: [],
  warnings: [],
});

const overlay = (perSlice: number[]) => ({ previewId: "p", analysis: "domains" as const, scale: 1, shape: [40, 8, 8] as [number, number, number], visible: true, perSlice });

const open = (m: StackMeta) =>
  renderHook(() => {
    usePeakSlice(m, useOpenDefaults(m));
  });

describe("the plane a stack opens on", () => {
  it("is the first slice for a depth analysis, where the dye enters, never a dark middle one while its preview runs", () => {
    expect(openingSlice(5, true)).toBe(0);
    expect(openingSlice(5, false)).toBe(2);
    act(() => useAnalyze.setState({ analysis: "depth" }));
    act(() => useApp.getState().openStack("/z.tif"));
    open(meta("/z.tif"));
    expect(useApp.getState().index.z).toBe(0);
    // its profile lands: the brightest slice, as the user had not moved
    act(() => useApp.setState({ signal: [1, 3, 9, 2, 1] }));
    expect(useApp.getState().index.z).toBe(2);
    act(() => useAnalyze.setState({ analysis: null }));
  });

  it("is the first slice for a depth analysis known only once the catalog loads after the stack opened (r13 desktop N3)", () => {
    act(() => useAnalyze.setState({ analysis: "depth" }));
    catalog.loaded = false;
    act(() => useApp.getState().openStack("/f.tif"));
    const view = open(meta("/f.tif"));
    expect(useApp.getState().index.z).toBe(2);
    catalog.loaded = true;
    view.rerender();
    expect(useApp.getState().index.z).toBe(0);
    // then its profile's brightest slice, as the user had not moved
    act(() => useApp.setState({ signal: [1, 9, 3, 2, 1] }));
    expect(useApp.getState().index.z).toBe(1);

    // a slice the user chose before the catalog loaded is kept
    catalog.loaded = false;
    act(() => useApp.getState().openStack("/g.tif"));
    const moved = open(meta("/g.tif"));
    act(() => useApp.getState().setIndex("z", 3));
    catalog.loaded = true;
    moved.rerender();
    expect(useApp.getState().index.z).toBe(3);
    act(() => useAnalyze.setState({ analysis: null }));
  });

  it("is the middle until the first preview lands, then the plane where it found the most", () => {
    act(() => useApp.getState().openStack("/a.tif"));
    open(meta("/a.tif"));
    expect(useApp.getState().index.z).toBe(2);
    act(() => useApp.setState({ overlay: overlay([0, 1, 0, 0, 4]) }));
    expect(useApp.getState().index.z).toBe(4);
    // a later preview of the same stack leaves the plane where the user is
    act(() => useApp.getState().setIndex("z", 1));
    act(() => useApp.setState({ overlay: overlay([9, 0, 0, 0, 0]) }));
    expect(useApp.getState().index.z).toBe(1);
  });

  it("shows a depth preview's brightest slice, never a dark middle one, once its profile lands", () => {
    act(() => useApp.getState().openStack("/d.tif"));
    open(meta("/d.tif"));
    expect(useApp.getState().index.z).toBe(2);
    act(() => useApp.setState({ signal: [40, 90, 30, 5, 0] }));
    expect(useApp.getState().index.z).toBe(1);
  });

  it("stays where the user moved before the preview landed, and on the middle when nothing was found", () => {
    act(() => useApp.getState().openStack("/b.tif"));
    open(meta("/b.tif"));
    act(() => useApp.getState().setIndex("z", 0));
    act(() => useApp.setState({ overlay: overlay([0, 0, 0, 3, 0]) }));
    expect(useApp.getState().index.z).toBe(0);

    act(() => useApp.getState().openStack("/c.tif"));
    open(meta("/c.tif"));
    act(() => useApp.setState({ overlay: overlay([0, 0, 0, 0, 0]) }));
    expect(useApp.getState().index.z).toBe(2);
  });

  it("moves to a dye's brightest slice when an analysis that found nothing was switched for Dye penetration", () => {
    act(() => useApp.getState().openStack("/e.tif"));
    open(meta("/e.tif"));
    act(() => useApp.setState({ overlay: overlay([0, 0, 0, 0, 0]) }));
    expect(useApp.getState().index.z).toBe(2);
    act(() => useApp.setState({ overlay: null, signal: [70, 40, 10, 2, 0] }));
    expect(useApp.getState().index.z).toBe(0);
  });

  it("keeps the open stack's channels when its tile is clicked again, so its picture is never left black", () => {
    act(() => useApp.getState().openStack("/h.tif"));
    open(meta("/h.tif"));
    expect(useApp.getState().channels).toHaveLength(1);
    act(() => useApp.getState().openStack("/h.tif"));
    expect(useApp.getState().channels).toHaveLength(1);
  });
});
