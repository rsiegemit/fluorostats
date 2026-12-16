import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { setSingleKeys } from "@/lib/shortcuts";
import { useViewerKeys } from "./useViewerKeys";

/** The viewer: keys act only with focus inside it. */
const viewer = document.createElement("div");
document.body.append(viewer);

/** A key pressed with focus on `target` (the viewer by default). */
function press(key: string, target: HTMLElement = viewer, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

function setup() {
  const onChannel = vi.fn();
  const onAutoContrast = vi.fn();
  const onMode = vi.fn();
  const onOutlines = vi.fn();
  const onPlane = vi.fn();
  const onMip = vi.fn();
  const root = { current: viewer };
  renderHook(() =>
    useViewerKeys({ root, enabled: true, stepAxis: "z", stepLen: 10, onFit: vi.fn(), onZoom: vi.fn(), space: { current: false }, onMode, onOutlines, onChannel, onAutoContrast, onPlane, onMip }),
  );
  return { onChannel, onAutoContrast, onMode, onOutlines, onPlane, onMip };
}

describe("the viewer's keys", () => {
  it("1 to 9 show or hide that channel, A auto-contrasts, Q W E and O as before", () => {
    const k = setup();
    expect(press("1").defaultPrevented).toBe(true);
    press("3");
    press("9");
    expect(k.onChannel.mock.calls).toEqual([[0], [2], [8]]);
    press("a");
    expect(k.onAutoContrast).toHaveBeenCalledTimes(1);
    press("w");
    press("o");
    expect(k.onMode).toHaveBeenCalledWith("ortho");
    expect(k.onOutlines).toHaveBeenCalledTimes(1);
  });

  it("Z, Y and X pick the plane and M the maximum projection", () => {
    const k = setup();
    for (const key of ["z", "y", "x", "m"]) expect(press(key).defaultPrevented).toBe(true);
    expect(k.onPlane.mock.calls).toEqual([["z"], ["y"], ["x"]]);
    expect(k.onMip).toHaveBeenCalledTimes(1);
  });

  it("0, Shift with a digit and ⌘ with a letter are not theirs", () => {
    const k = setup();
    press("0");
    press("!", viewer, { shiftKey: true, code: "Digit1" });
    press("a", viewer, { metaKey: true });
    expect(k.onChannel).not.toHaveBeenCalled();
    expect(k.onAutoContrast).not.toHaveBeenCalled();
  });

  it("are ignored while typing in a field", () => {
    const k = setup();
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    document.body.append(input, area);
    for (const field of [input, area]) {
      for (const key of ["1", "a", "q", "o", "z", "m"]) expect(press(key, field).defaultPrevented).toBe(false);
    }
    expect(k.onChannel).not.toHaveBeenCalled();
    expect(k.onAutoContrast).not.toHaveBeenCalled();
    expect(k.onMode).not.toHaveBeenCalled();
    expect(k.onOutlines).not.toHaveBeenCalled();
    expect(k.onPlane).not.toHaveBeenCalled();
    expect(k.onMip).not.toHaveBeenCalled();
    input.remove();
    area.remove();
  });

  it("do nothing with focus outside the viewer, or with single keys turned off", () => {
    const k = setup();
    for (const key of ["1", "a", "q", "o"]) expect(press(key, document.body).defaultPrevented).toBe(false);
    setSingleKeys(false);
    for (const key of ["1", "a", "q", "o"]) expect(press(key).defaultPrevented).toBe(false);
    setSingleKeys(true);
    expect(k.onChannel).not.toHaveBeenCalled();
    expect(k.onMode).not.toHaveBeenCalled();
    expect(press("o").defaultPrevented).toBe(true);
  });
});
