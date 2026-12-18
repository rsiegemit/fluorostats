import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DraftStack } from "./draft";
import { useRovingTiles } from "./useRovingTiles";

const stack = (id: string) => ({ id, path: `/d/A/${id}.tif`, label: null, role: "primary", suggestion: null }) as DraftStack;

describe("Delete on a tile", () => {
  it("leaves out every selected stack when the tile is among them, else its own stack alone", () => {
    const onLeaveOut = vi.fn();
    const row = { current: null };
    const { result } = renderHook(() => useRovingTiles(row, row, [stack("a"), stack("b")], onLeaveOut, ["a", "c"]));
    result.current.leaveOut(0, true);
    result.current.leaveOut(1, true);
    result.current.leaveOut(0);
    expect(onLeaveOut.mock.calls).toEqual([[["a", "c"]], [["b"]], [["a"]]]);
  });
});
