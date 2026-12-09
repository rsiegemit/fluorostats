import { renderHook } from "@testing-library/react";
import { createRef } from "react";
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

  it("are ignored while typing", () => {
    const view = vi.fn();
    renderHook(() => useViewShortcuts(createRef<HTMLElement>(), view));
    const input = document.createElement("input");
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(view).not.toHaveBeenCalled();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "!", code: "Digit1", shiftKey: true, bubbles: true }));
    expect(view).toHaveBeenCalledWith("top");
    input.remove();
  });
});
