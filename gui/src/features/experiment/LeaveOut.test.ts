import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Draft } from "./model";
import { useLeaveOut } from "./LeaveOut";

const draft = {
  conditions: [{ id: "c", name: "A", stacks: [{ id: "s1", path: "/d/A/a1.tif" }, { id: "s2", path: "/d/A/a2.tif" }], blanks: [] }],
} as unknown as Draft;

afterEach(() => vi.useRealTimers());

describe("leaving stacks out", () => {
  it("removes them at once, names what went, and Undo loads the draft as it was", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.leaveOut(["s1"]));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeStacks", stackIds: ["s1"] });
    expect(result.current.undo).toBe("a1 left out");
    act(() => result.current.restore());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "load", draft });
    expect(result.current.undo).toBeNull();
  });

  it("counts several, ignores unknown ids, and stops offering Undo after a while", () => {
    vi.useFakeTimers();
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.leaveOut(["nope"]));
    expect(dispatch).not.toHaveBeenCalled();
    act(() => result.current.leaveOut(["s1", "s2"]));
    expect(result.current.undo).toBe("2 stacks left out");
    act(() => vi.advanceTimersByTime(10_000));
    expect(result.current.undo).toBeNull();
    act(() => result.current.leaveOut(["s2"]));
    act(() => result.current.dismiss());
    expect(result.current.undo).toBeNull();
  });
});
