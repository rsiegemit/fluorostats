import { crosshair, firstPaneCorner, paneLabels, fittedBox, hitTest, orthoLayout, sliceLayout, toStack } from "./layout";

describe("firstPaneCorner", () => {
  it("is the XY pane's bottom-right on screen, above the XZ strip", () => {
    const l = orthoLayout([1, 10, 100, 200], [2, 1, 1]);
    const corner = firstPaneCorner(l, { zoom: 2, tx: 5, ty: 7 });
    expect(corner).toEqual({ right: 5 + 200 * 2, bottom: 7 + 100 * 2 });
    expect(corner.bottom).toBeLessThan(7 + l.panes[1]!.y * 2); // the XZ strip starts lower
  });
});

describe("paneLabels", () => {
  it("names each side strip at its top-left corner on screen, never the XY image", () => {
    const l = orthoLayout([1, 10, 100, 200], [2, 1, 1]);
    const labels = paneLabels(l, { zoom: 2, tx: 5, ty: 7 });
    expect(labels).toEqual([
      { name: "XZ", left: 5 + l.panes[1]!.x * 2, top: 7 + l.panes[1]!.y * 2 },
      { name: "YZ", left: 5 + l.panes[2]!.x * 2, top: 7 + l.panes[2]!.y * 2 },
    ]);
  });

  it("names nothing in a single slice", () => {
    expect(paneLabels(sliceLayout([1, 10, 100, 200], [2, 1, 1], "y"), { zoom: 1, tx: 0, ty: 0 })).toEqual([]);
  });
});

describe("fittedBox", () => {
  it("frames the layout at its own aspect in the room given, in whole pixels", () => {
    expect(fittedBox({ width: 20, height: 10 }, 400, 400)).toEqual({ width: 400, height: 200 });
    expect(fittedBox({ width: 10, height: 10 }, 700, 333.6)).toEqual({ width: 333, height: 333 });
    expect(fittedBox({ width: 10, height: 10 }, -5, 100)).toEqual({ width: 0, height: 0 });
  });
});

const shape: [number, number, number, number] = [1, 10, 20, 40];
const voxel: [number, number, number] = [3, 0.5, 0.5];

describe("sliceLayout", () => {
  it("sizes panes in µm with the true aspect", () => {
    expect(sliceLayout(shape, voxel, "z")).toMatchObject({ width: 20, height: 10 });
    expect(sliceLayout(shape, voxel, "y")).toMatchObject({ width: 20, height: 30 });
    expect(sliceLayout(shape, voxel, "x")).toMatchObject({ width: 10, height: 30 });
  });
});

describe("orthoLayout", () => {
  const o = orthoLayout(shape, voxel);
  const [xy, xz, yz] = o.panes;
  it("puts XZ below and a transposed YZ to the right", () => {
    expect(xz!.x).toBe(0);
    expect(xz!.y).toBeGreaterThan(xy!.h);
    expect(xz!.w).toBe(xy!.w);
    expect(yz!.transpose).toBe(true);
    expect(yz!.h).toBe(xy!.h);
    expect(yz!.w).toBe(30);
    expect(o.width).toBeCloseTo(yz!.x + yz!.w);
  });
  it("hit-tests the transposed pane with columns running down", () => {
    const hit = hitTest(o, yz!.x + 7, 2.2);
    expect(hit).toEqual({ pane: 2, col: 4, row: 2 });
  });
  it("misses the gap", () => expect(hitTest(o, xy!.w + 0.01, 1)).toBeNull());
  it("draws crosshairs through the current indices", () => {
    const idx = { z: 2, y: 3, x: 5 };
    const [v, h] = crosshair(xy!, idx);
    expect(v![0]).toBeCloseTo(5.5 * 0.5);
    expect(h![1]).toBeCloseTo(3.5 * 0.5);
    const [v2, h2] = crosshair(yz!, idx);
    expect(v2![0] - yz!.x).toBeCloseTo(2.5 * 3);
    expect(h2![1]).toBeCloseTo(3.5 * 0.5);
  });
});

describe("toStack", () => {
  const idx = { z: 1, y: 2, x: 3 };
  it("maps plane pixels back to x, y, z", () => {
    expect(toStack("z", 7, 8, idx)).toEqual({ x: 7, y: 8, z: 1 });
    expect(toStack("y", 7, 8, idx)).toEqual({ x: 7, z: 8, y: 2 });
    expect(toStack("x", 7, 8, idx)).toEqual({ y: 7, z: 8, x: 3 });
  });
});
