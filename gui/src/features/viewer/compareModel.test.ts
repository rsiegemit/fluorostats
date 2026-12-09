import { describe, expect, it } from "vitest";
import { COMPARE_MAX, toggleCompared } from "@/app/store";
import { compareFolders, compareGrid, paneName, planeOf } from "./compareModel";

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

  it("shows a shorter stack's last plane past its end", () => {
    expect(planeOf(50, 100)).toBe(50);
    expect(planeOf(90, 60)).toBe(59);
    expect(planeOf(-1, 10)).toBe(0);
  });

  it("names a pane by its stack, with its folder when it is not the open stack's", () => {
    expect(paneName("/d/ALMA/dextran 2.oib", "/d/ALMA/dextran 1.oib")).toBe("dextran 2");
    expect(paneName("/d/GelMA/dextran 2.oib", "/d/ALMA/dextran 1.oib")).toBe("dextran 2, GelMA");
    expect(compareFolders(["/d/ALMA/1.oib", "/d/ALMA/2.oib", "/d/GelMA/1.oib"])).toBe("ALMA, GelMA");
  });
});
