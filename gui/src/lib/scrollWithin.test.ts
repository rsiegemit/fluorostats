import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollBox, scrollToTop } from "./scrollWithin";

/** A box that scrolls (overflow auto, content taller than it), holding `child` `offset` px down. */
function scroller(offset: number) {
  const box = document.createElement("div");
  box.style.overflowY = "auto";
  const child = document.createElement("section");
  box.append(child);
  document.body.append(box);
  Object.defineProperty(box, "scrollHeight", { value: 2000 });
  Object.defineProperty(box, "clientHeight", { value: 500 });
  box.scrollTop = 100;
  box.getBoundingClientRect = () => ({ top: 40 }) as DOMRect;
  child.getBoundingClientRect = () => ({ top: 40 + offset }) as DOMRect;
  box.scrollTo = vi.fn() as unknown as typeof box.scrollTo;
  return { box, child };
}

afterEach(() => document.body.replaceChildren());

describe("scrolling within a box", () => {
  it("scrolls the box an element sits in, to put the element at its top, and never the window", () => {
    const { box, child } = scroller(300);
    const windowScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    expect(scrollBox(child)).toBe(box);
    scrollToTop(child, false);
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 400, behavior: "auto" });
    expect(windowScroll).not.toHaveBeenCalled();
  });

  it("does nothing where nothing scrolls", () => {
    const loose = document.createElement("p");
    document.body.append(loose);
    expect(scrollBox(loose)).toBeNull();
    expect(() => scrollToTop(loose, true)).not.toThrow();
  });
});
