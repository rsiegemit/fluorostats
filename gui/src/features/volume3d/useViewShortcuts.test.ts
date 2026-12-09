import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { presetFor, useViewShortcuts } from "./useViewShortcuts";

describe("the 3D view's keys", () => {
  it("Shift 1, 2, 3 pick the views by key position; R resets; plain digits are the channels'", () => {
    expect(presetFor({ key: "!", code: "Digit1", shiftKey: true })).toBe("top");
    expect(presetFor({ key: "@", code: "Digit2", shiftKey: true })).toBe("side");
    expect(presetFor({ key: "#", code: "Digit3", shiftKey: true })).toBe("oblique");
    expect(presetFor({ key: "r", code: "KeyR", shiftKey: false })).toBe("reset");
    expect(presetFor({ key: "1", code: "Digit1", shiftKey: false })).toBeNull();
    expect(presetFor({ key: "$", code: "Digit4", shiftKey: true })).toBeNull();
  });

  it("act only with focus in the 3D view, never while typing", () => {
    const view = vi.fn();
    const stage = document.createElement("div");
    const input = document.createElement("input");
    document.body.append(stage, input);
    renderHook(() => useViewShortcuts({ current: stage }, view));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(view).not.toHaveBeenCalled();
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "!", code: "Digit1", shiftKey: true, bubbles: true }));
    expect(view).toHaveBeenCalledWith("top");
    stage.remove();
    input.remove();
  });
});
