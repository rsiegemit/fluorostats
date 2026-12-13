import { act, renderHook } from "@testing-library/react";
import { vi } from "vitest";
import type { StackMeta } from "@/api/types";
import { CATALOG, catalogEntry } from "@/test/catalog";
import { useRefitAfterPlanes } from "./PlanesQuestion";
import { analysisUnfit } from "./requests";

const meta = (shape: [number, number, number, number], planes: StackMeta["planes"] = null) =>
  ({ path: "/d/Ctrl_1.tif", name: "Ctrl_1.tif", shape, dtype: "uint16", voxel_size_um: [1, 1, 1], voxel_size_source: "file", channels: [], warnings: [], unlabelled_planes: 7, planes }) as StackMeta;

// Regression (r15 ood N19): after "Channels of one image", 3D network stayed chosen and offered without "(needs a z-stack)"
describe("an answer about a stack's planes", () => {
  it("moves off an analysis the stack no longer fits, once it is read again as answered", () => {
    const choose = vi.fn();
    const network = catalogEntry("quant3d");
    const { result, rerender } = renderHook(({ m }) => useRefitAfterPlanes(CATALOG, network, m, choose), { initialProps: { m: meta([1, 7, 64, 64]) } });
    act(() => result.current("channels"));
    expect(choose).not.toHaveBeenCalled(); // still the stack read before the answer
    rerender({ m: meta([7, 1, 64, 64], "channels") });
    expect(choose).toHaveBeenCalledOnce();
    const chosen = CATALOG.find((a) => a.id === choose.mock.calls[0]![0])!;
    expect(analysisUnfit(chosen, 1, 7)).toBeNull();
    expect(chosen.previewable).toBe(true);
  });

  it("keeps an analysis the stack still fits", () => {
    const choose = vi.fn();
    const { result, rerender } = renderHook(({ m }) => useRefitAfterPlanes(CATALOG, catalogEntry("quant3d"), m, choose), { initialProps: { m: meta([1, 7, 64, 64]) } });
    act(() => result.current("z"));
    rerender({ m: meta([1, 7, 64, 64], "z") });
    expect(choose).not.toHaveBeenCalled();
  });
});
