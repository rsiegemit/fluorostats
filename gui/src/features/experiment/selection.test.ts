import { describe, expect, it } from "vitest";
import { clickSelect, noSelection } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const plain = { shift: false, toggle: false };
const shift = { shift: true, toggle: false };
const toggle = { shift: false, toggle: true };

describe("clicking stacks", () => {
  it("selects one, and a second click on it clears it", () => {
    const one = clickSelect(noSelection, "b", plain, order);
    expect(one.ids).toEqual(["b"]);
    expect(clickSelect(one, "c", plain, order).ids).toEqual(["c"]);
    expect(clickSelect(one, "b", plain, order)).toEqual(noSelection);
  });

  it("Shift selects a range from the last click, either way", () => {
    const one = clickSelect(noSelection, "b", plain, order);
    expect(clickSelect(one, "d", shift, order).ids).toEqual(["b", "c", "d"]);
    expect(clickSelect(clickSelect(noSelection, "d", plain, order), "a", shift, order).ids).toEqual(["a", "b", "c", "d"]);
    // without an anchor, Shift-click just selects
    expect(clickSelect(noSelection, "c", shift, order).ids).toEqual(["c"]);
  });

  it("Cmd / Ctrl adds or removes one, and adds a range with Shift", () => {
    let sel = clickSelect(noSelection, "a", plain, order);
    sel = clickSelect(sel, "c", toggle, order);
    expect(sel.ids).toEqual(["a", "c"]);
    sel = clickSelect(sel, "a", toggle, order);
    expect(sel.ids).toEqual(["c"]);
    // the range runs from the last stack clicked (a, just removed) and adds to what is selected
    sel = clickSelect(sel, "e", { shift: true, toggle: true }, order);
    expect([...sel.ids].sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
});
