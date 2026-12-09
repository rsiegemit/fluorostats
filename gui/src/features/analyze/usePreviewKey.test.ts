import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { usePreviewKey } from "./usePreviewKey";

const press = (target: HTMLElement, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe("Enter updates the preview", () => {
  it("from the page or the viewer, which is focused only to take keys", () => {
    const update = vi.fn();
    renderHook(() => usePreviewKey(update, true));
    expect(press(document.body).defaultPrevented).toBe(true);
    const viewer = document.createElement("div");
    viewer.tabIndex = -1;
    document.body.append(viewer);
    press(viewer);
    expect(update).toHaveBeenCalledTimes(2);
    viewer.remove();
  });

  it("not while typing in a field, on a button Enter presses, with a modifier, or for an analysis without a preview", () => {
    const update = vi.fn();
    const { rerender } = renderHook(({ on }) => usePreviewKey(update, on), { initialProps: { on: true } });
    const input = document.createElement("input");
    const button = document.createElement("button");
    document.body.append(input, button);
    expect(press(input).defaultPrevented).toBe(false);
    expect(press(button).defaultPrevented).toBe(false);
    press(document.body, { metaKey: true });
    press(document.body, { shiftKey: true });
    rerender({ on: false });
    press(document.body);
    expect(update).not.toHaveBeenCalled();
    input.remove();
    button.remove();
  });
});
