import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { typingIn } from "./shortcuts";
import { useModKey } from "./useModKey";

const press = (target: EventTarget, init: KeyboardEventInit) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

describe("⌘ / Ctrl shortcuts (⌘O library, ⌘E export)", () => {
  it("run with ⌘ or Ctrl and the letter, and keep the browser's own action from running", () => {
    const action = vi.fn();
    renderHook(() => useModKey("e", action));
    expect(press(document.body, { key: "e", metaKey: true }).defaultPrevented).toBe(true);
    press(document.body, { key: "E", ctrlKey: true });
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("not without the modifier, with Shift or Alt, for another letter, or while typing", () => {
    const action = vi.fn();
    renderHook(() => useModKey("o", action));
    const input = document.createElement("input");
    document.body.append(input);
    press(document.body, { key: "o" });
    press(document.body, { key: "o", metaKey: true, shiftKey: true });
    press(document.body, { key: "o", ctrlKey: true, altKey: true });
    press(document.body, { key: "p", metaKey: true });
    expect(press(input, { key: "o", metaKey: true }).defaultPrevented).toBe(false);
    expect(action).not.toHaveBeenCalled();
    input.remove();
  });
});

describe("typingIn", () => {
  it("is true in text fields and editable text, false elsewhere", () => {
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const inside = document.createElement("span");
    editable.append(inside);
    document.body.append(editable);
    expect(typingIn(document.createElement("input"))).toBe(true);
    expect(typingIn(document.createElement("select"))).toBe(true);
    expect(typingIn(inside)).toBe(true);
    expect(typingIn(document.createElement("button"))).toBe(false);
    expect(typingIn(null)).toBe(false);
    editable.remove();
  });
});
