import { describe, expect, it } from "vitest";
import { COMPARE_MAX, toggleCompared } from "@/app/store";
import { compareFolders, compareGrid, compareWidth, paneName, planeOf, railOrder } from "./compareModel";

describe("choosing the stacks to compare", () => {
  it("starts from the open stack, adds and takes out with each ⌘-click, and keeps the open one", () => {
    const one = toggleCompared([], "/a/1.tif", "/a/2.tif");
    expect(one).toEqual(["/a/1.tif", "/a/2.tif"]);
    const two = toggleCompared(one, "/a/1.tif", "/b/3.tif");
    expect(two).toEqual(["/a/1.tif", "/a/2.tif", "/b/3.tif"]);
    expect(toggleCompared(two, "/a/1.tif", "/a/2.tif")).toEqual(["/a/1.tif", "/b/3.tif"]);
    expect(toggleCompared(two, "/a/1.tif", "/a/1.tif")).toEqual(two);
    // chosen out of order, they still sit as the rail lists them
    expect(toggleCompared(["/a/1.tif", "/a/10.tif"], "/a/1.tif", "/a/2.tif")).toEqual(["/a/1.tif", "/a/2.tif", "/a/10.tif"]);
  });

  it(`never shows more than ${COMPARE_MAX}`, () => {
    const full = ["/a/1", "/a/2", "/a/3", "/a/4"];
    expect(toggleCompared(full, "/a/1", "/a/5")).toEqual(full);
  });
});

describe("the compare grid", () => {
  it("puts two or three in a row and four as two by two", () => {
    expect(compareGrid(2)).toEqual({ columns: 2, rows: 1 });
    expect(compareGrid(3)).toEqual({ columns: 3, rows: 1 });
    expect(compareGrid(4)).toEqual({ columns: 2, rows: 2 });
  });

  it("once measured, arranges the panes so each image is drawn largest", () => {
    // four square stacks in a wide, short area: one row, not two by two with bars beside each
    expect(compareGrid(4, { width: 1600, height: 400 }, 1)).toEqual({ columns: 4, rows: 1 });
    // four square stacks in a square area: two by two
    expect(compareGrid(4, { width: 800, height: 800 }, 1)).toEqual({ columns: 2, rows: 2 });
    // three wide stacks in a tall area: one above the other
    expect(compareGrid(3, { width: 600, height: 900 }, 3)).toEqual({ columns: 1, rows: 3 });
    expect(compareGrid(3, null, 1)).toEqual({ columns: 3, rows: 1 });
  });

  it("narrows the panes to their images, so no black bars stand beside them", () => {
    // four square stacks two by two in a wide room: each pane as wide as its image (its height under the name row)
    expect(compareWidth({ width: 1650, height: 1220 }, { columns: 2, rows: 2 }, 1, 28)).toBe(2 * (610 - 28) + 1);
    // a room narrower than the images keeps its width
    expect(compareWidth({ width: 600, height: 1220 }, { columns: 2, rows: 2 }, 1, 28)).toBe(600);
    expect(compareWidth(null, { columns: 2, rows: 2 }, 1, 28)).toBeNull();
  });

  it("shows the panes in the rail's order, whichever was open first", () => {
    expect(railOrder(["/d/dextran 2.oib", "/d/control.oib", "/d/dextran 10.oib", "/d/dextran 1.oib"])).toEqual(["/d/control.oib", "/d/dextran 1.oib", "/d/dextran 2.oib", "/d/dextran 10.oib"]);
  });

  it("shows a shorter stack's last plane past its end", () => {
    expect(planeOf(50, 100)).toBe(50);
    expect(planeOf(90, 60)).toBe(59);
    expect(planeOf(-1, 10)).toBe(0);
  });

  it("names a pane by its stack, with its folder when it is not the open stack's", () => {
    expect(paneName("/d/Agar/dextran 2.oib", "/d/Agar/dextran 1.oib")).toBe("dextran 2");
    expect(paneName("/d/Glass/dextran 2.oib", "/d/Agar/dextran 1.oib")).toBe("dextran 2, Glass");
    expect(compareFolders(["/d/Agar/1.oib", "/d/Agar/2.oib", "/d/Glass/1.oib"])).toBe("Agar, Glass");
  });
});
