import { hexToRgb } from "@/lib/color";
import {
  axisLength,
  composite,
  describeCalibration,
  displayValue,
  logHeights,
  niceScaleBar,
  overlayIndex,
  percentileRange,
  planeGeometry,
} from "./maths";
import { Lru } from "./lru";
import { fitView, toWorld, zoomAt } from "./view";

describe("displayValue", () => {
  it("maps the window linearly and clamps outside it", () => {
    expect(displayValue(0, 0, 255, 1)).toBe(0);
    expect(displayValue(255, 0, 255, 1)).toBe(1);
    expect(displayValue(150, 100, 200, 1)).toBeCloseTo(0.5);
    expect(displayValue(50, 100, 200, 1)).toBe(0);
    expect(displayValue(250, 100, 200, 1)).toBe(1);
  });
  it("applies gamma as t^gamma", () => {
    expect(displayValue(150, 100, 200, 2)).toBeCloseTo(0.25);
    expect(displayValue(150, 100, 200, 0.5)).toBeCloseTo(Math.SQRT1_2);
  });
  it("treats an empty window as a threshold", () => {
    expect(displayValue(99, 100, 100, 1)).toBe(0);
    expect(displayValue(100, 100, 100, 1)).toBe(1);
  });
});

describe("composite", () => {
  const green = { min: 0, max: 255, gamma: 1, rgb: hexToRgb("#00ff00") };
  const magenta = { min: 0, max: 255, gamma: 1, rgb: hexToRgb("#ff00ff") };

  it("colours one channel", () => {
    const out = composite([new Uint8Array([0, 255])], [green], 2, 1);
    expect([...out]).toEqual([0, 0, 0, 255, 0, 255, 0, 255]);
  });
  it("adds channels and clamps at white", () => {
    const out = composite([new Uint8Array([255]), new Uint8Array([255])], [green, magenta], 1, 1);
    expect([...out]).toEqual([255, 255, 255, 255]);
  });
  it("adds partial intensities without clamping below white", () => {
    const half = { ...green, max: 254 };
    const out = composite([new Uint8Array([127]), new Uint8Array([0])], [half, magenta], 1, 1);
    expect(out[1]).toBe(128);
    expect(out[0]).toBe(0);
  });
  it("skips hidden (null) channels", () => {
    const out = composite([null, new Uint8Array([255])], [green, magenta], 1, 1);
    expect([...out]).toEqual([255, 0, 255, 255]);
  });
});

describe("niceScaleBar", () => {
  it("picks 1-2-5 lengths that fit", () => {
    expect(niceScaleBar(1, 120).um).toBe(100);
    expect(niceScaleBar(0.5, 120).um).toBe(50);
    expect(niceScaleBar(2.5, 120).um).toBe(200);
    expect(niceScaleBar(0.31, 120).um).toBe(20);
  });

  it("is in pixels for a file that records no pixel size, never in placeholder µm", () => {
    expect(niceScaleBar(1, 120, true).label).toBe("100 px");
    expect(niceScaleBar(100, 120, true).label).toBe("10,000 px");
    expect(niceScaleBar(1, 120).label).toBe("100 µm");
  });
  it("reports the bar length in screen pixels", () => {
    const b = niceScaleBar(0.5, 120);
    expect(b.px).toBe(100);
    expect(b.px).toBeLessThanOrEqual(120);
  });
  it("labels in µm, mm or nm", () => {
    expect(niceScaleBar(1, 120).label).toBe("100 µm");
    expect(niceScaleBar(20, 120).label).toBe("2,000 µm");
    expect(niceScaleBar(200, 120).label).toBe("20 mm");
    expect(niceScaleBar(0.005, 120).label).toBe("500 nm");
  });
});

describe("overlayIndex", () => {
  it("never pools z", () => expect(overlayIndex("z", 17, 4, 40, 40)).toBe(17));
  it("pools y and x by the scale", () => {
    expect(overlayIndex("y", 17, 4, 64, 16)).toBe(4);
    expect(overlayIndex("x", 3, 4, 64, 16)).toBe(0);
    expect(overlayIndex("x", 8, 4, 64, 16)).toBe(2);
  });
  // Regression (r19 N1): "Channels of one image" leaves 1 z while the viewer rests on slice 2: a 400
  it("stays on the stack: a slice past its last is its last, never a plane that is not there", () => {
    expect(overlayIndex("z", 1, 1, 1, 5)).toBe(0);
    expect(overlayIndex("y", 70, 2, 64, 32)).toBe(31);
  });
  // Regression (r21 N1): back to z-slices, the stack has 2 z but the overlay on screen is of the earlier 1-plane reading: a 400
  it("stays on the overlay: the stack's second slice over a one-plane overlay is its plane 0", () => {
    expect(overlayIndex("z", 1, 1, 2, 1)).toBe(0);
    expect(overlayIndex("y", 40, 2, 64, 8)).toBe(7);
  });
  it("treats scale 1 as identity", () => expect(overlayIndex("y", 9, 1, 64, 64)).toBe(9));
});

describe("percentileRange", () => {
  it("finds the 0.1 and 99.9 % bins", () => {
    const counts = new Array(256).fill(0);
    counts[10] = 5;
    counts[100] = 990;
    counts[200] = 5;
    expect(percentileRange(counts)).toEqual([10, 200]);
    expect(percentileRange(counts, 0.01, 0.99)).toEqual([100, 100 + 1]);
  });
  it("ignores the extreme tails of a uniform histogram", () => {
    const counts = new Array(256).fill(1000);
    const [lo, hi] = percentileRange(counts);
    expect(lo).toBe(0);
    expect(hi).toBe(255);
    const [lo2, hi2] = percentileRange(counts, 0.1, 0.9);
    expect(lo2).toBe(25);
    expect(hi2).toBe(230);
  });
  it("keeps a non-empty window on a single-value histogram", () => {
    const counts = new Array(256).fill(0);
    counts[255] = 50;
    expect(percentileRange(counts)).toEqual([254, 255]);
    counts[255] = 0;
    counts[0] = 50;
    expect(percentileRange(counts)).toEqual([0, 1]);
  });
  it("returns the full range for an empty histogram", () => expect(percentileRange(new Array(256).fill(0))).toEqual([0, 255]));
});

describe("logHeights", () => {
  it("scales log counts to [0, 1]", () => {
    const h = logHeights([0, 9, 99]);
    expect(h[0]).toBe(0);
    expect(h[2]).toBe(1);
    expect(h[1]).toBeCloseTo(Math.log(10) / Math.log(100));
  });
  it("handles an empty histogram", () => expect(logHeights([0, 0])).toEqual([0, 0]));
});

describe("planeGeometry", () => {
  const shape: [number, number, number, number] = [2, 10, 30, 40];
  const voxel: [number, number, number] = [5, 0.5, 0.5];
  it("XY plane has square pixels", () => {
    expect(planeGeometry(shape, voxel, "z")).toMatchObject({ cols: 40, rows: 30, rowAspect: 1, umPerCol: 0.5 });
  });
  it("XZ and YZ stretch rows by z/xy", () => {
    expect(planeGeometry(shape, voxel, "y")).toMatchObject({ cols: 40, rows: 10, rowAspect: 10, rowAxis: "z" });
    expect(planeGeometry(shape, voxel, "x")).toMatchObject({ cols: 30, rows: 10, colAxis: "y", rowAspect: 10 });
  });
  it("axisLength reads the (C, Z, Y, X) shape", () => {
    expect(axisLength(shape, "z")).toBe(10);
    expect(axisLength(shape, "y")).toBe(30);
    expect(axisLength(shape, "x")).toBe(40);
  });
});

describe("describeCalibration", () => {
  it("recognises a calibrated file", () => expect(describeCalibration("z:file,y:file,x:file").calibrated).toBe(true));
  it("flags the placeholder", () => {
    const d = describeCalibration("z:default,y:default,x:default");
    expect(d).toEqual({ text: "Not calibrated: 1 µm placeholder", calibrated: false });
  });
  it("names partially missing axes", () => {
    expect(describeCalibration("z:default,y:file,x:file").text).toContain("for z");
  });
  it("ignores the z of a single plane, which nothing measures", () => {
    expect(describeCalibration("z:default,y:file,x:file", 1)).toEqual({ text: "Read from the file", calibrated: true });
    expect(describeCalibration("z:default,y:default,x:default", 1).calibrated).toBe(false);
  });
});

describe("view transform", () => {
  it("fits and centres", () => {
    const v = fitView(100, 50, 248, 248, 24);
    expect(v.zoom).toBe(2);
    expect(v.tx).toBe(24);
    expect(v.ty).toBe(74);
  });
  it("zooms around a fixed screen point", () => {
    const v = { zoom: 1, tx: 10, ty: 20 };
    const before = toWorld(v, 60, 70);
    const after = toWorld(zoomAt(v, 2, 60, 70), 60, 70);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });
});

describe("Lru", () => {
  it("evicts the least recently used past the budget", () => {
    const lru = new Lru<Uint8Array>(10, (v) => v.length);
    lru.set("a", new Uint8Array(4));
    lru.set("b", new Uint8Array(4));
    lru.get("a");
    lru.set("c", new Uint8Array(4));
    expect(lru.has("a")).toBe(true);
    expect(lru.has("b")).toBe(false);
    expect(lru.bytes).toBe(8);
  });
  it("keeps one oversized item", () => {
    const lru = new Lru<Uint8Array>(2, (v) => v.length);
    lru.set("a", new Uint8Array(5));
    expect(lru.size).toBe(1);
  });
});
