import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StackMeta } from "@/api/types";
import { useApp } from "@/app/store";
import { useOpenDefaults, usePeakSlice } from "./useStackState";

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

const overlay = (perSlice: number[]) => ({ previewId: "p", analysis: "domains" as const, scale: 1, visible: true, perSlice });

const open = (m: StackMeta) =>
  renderHook(() => {
    useOpenDefaults(m);
    usePeakSlice(m);
  });

describe("the plane a stack opens on", () => {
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
});
