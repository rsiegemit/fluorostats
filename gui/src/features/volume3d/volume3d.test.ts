import { describe, expect, it } from "vitest";
import { clipRange, fitDistance, niceStep, physicalExtent, presetDirection, renderCamera, ticks, worldScale } from "./geometry";
import { adaptQuality, stepsFor, QUALITY_SPEC } from "./quality";
import { applyWindow, channelWindow, correctAlpha, drawnChannels, sampleAlpha } from "./transfer";
import { displayValue } from "@/features/viewer/maths";

describe("geometry", () => {
  it("gives the physical box in x, y, z order from a Z, Y, X grid", () => {
    // 100 slices at 2 µm, 512 × 256 pixels at 0.5 µm
    expect(physicalExtent([100, 256, 512], [2, 0.5, 0.5])).toEqual([256, 128, 200]);
  });

  it("scales the longest side to 1", () => {
    expect(worldScale([256, 128, 200])).toBeCloseTo(1 / 256);
  });

  it("picks round tick steps", () => {
    expect(niceStep(256, 5)).toBe(100);
    expect(niceStep(240, 5)).toBe(50);
    expect(niceStep(9, 5)).toBe(2);
    expect(niceStep(0, 5)).toBe(0);
    expect(ticks(256, 5)).toEqual([0, 100, 200]);
    expect(ticks(1, 4)).toEqual([0, 0.5, 1]);
  });

  it("fits a cube's bounding sphere in the narrower field of view", () => {
    const d = fitDistance([1, 1, 1], 90, 1, 1);
    // radius √3/2, half-angle 45°: d = r / sin 45°
    expect(d).toBeCloseTo(Math.sqrt(3) / 2 / Math.SQRT1_2);
    // a tall, narrow view needs more distance than a wide one
    expect(fitDistance([1, 1, 1], 40, 0.5)).toBeGreaterThan(fitDistance([1, 1, 1], 40, 2));
  });

  it("gives unit preset directions; top looks down the stack", () => {
    for (const p of ["top", "side", "oblique"] as const) expect(Math.hypot(...presetDirection(p))).toBeCloseTo(1);
    expect(presetDirection("top")[2]).toBeCloseTo(1);
    expect(presetDirection("side")).toEqual([0, -1, 0]);
  });

  it("turns the view's camera into a render's elevation and azimuth, the first slice on top as in the view", () => {
    // looking down the stack from its first slice is looking at the render from below its
    // slice axis, just past the pole so the render turns over (image top up, as in the view)
    expect(renderCamera(presetDirection("top"))).toEqual({ elev: -91, azim: -90 });
    // level views: over the pole (elevation 180) and half a circle round, i.e. the same viewpoint upside down
    expect(renderCamera([1, 0, 0])).toEqual({ elev: 180, azim: 180 });
    // world y is image −y: a camera on the image's +y side looks from render azimuth +90
    expect(renderCamera([0, -2, 0])).toEqual({ elev: 180, azim: -90 });
    expect(renderCamera([0, 0, -1]).elev).toBe(91);
  });

  it("keeps the view's viewpoint: the render camera looks from the same side of the stack", () => {
    const rad = Math.PI / 180;
    const d = presetDirection("oblique");
    const { elev, azim } = renderCamera(d);
    expect(Math.abs(elev)).toBeGreaterThan(90); // turned over: the render's up is the first slice
    // matplotlib's eye direction from (elev, azim), in render axes (image x, image y, slice)
    const eye = [Math.cos(elev * rad) * Math.cos(azim * rad), Math.cos(elev * rad) * Math.sin(azim * rad), Math.sin(elev * rad)];
    const expected = [d[0], -d[1], -d[2]]; // world y is image −y, world z points to the first slice
    eye.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 1));
  });

  it("maps an inclusive slice range to texture depth", () => {
    expect(clipRange(0, 99, 100)).toEqual([0, 1]);
    expect(clipRange(10, 19, 100)).toEqual([0.1, 0.2]);
    expect(clipRange(19, 10, 100)).toEqual([0.1, 0.2]);
    expect(clipRange(-5, 500, 100)).toEqual([0, 1]);
  });
});

describe("transfer", () => {
  it("windows bytes to 0–1 and applies gamma", () => {
    const w = channelWindow({ min: 51, max: 204, gamma: 1 });
    expect(w.lo).toBeCloseTo(0.2);
    expect(w.hi).toBeCloseTo(0.8);
    expect(applyWindow(0.1, w)).toBe(0);
    expect(applyWindow(0.5, w)).toBeCloseTo(0.5);
    expect(applyWindow(0.9, w)).toBe(1);
    expect(applyWindow(0.5, channelWindow({ min: 51, max: 204, gamma: 2 }))).toBeCloseTo(0.25);
  });

  it("never divides by an empty window", () => {
    const w = channelWindow({ min: 100, max: 100, gamma: 0 });
    expect(w.hi).toBeGreaterThan(w.lo);
    expect(w.gamma).toBe(1);
    expect(Number.isFinite(applyWindow(0.5, w))).toBe(true);
  });

  it("thresholds an empty or inverted window at max, like the 2D viewer", () => {
    for (const [min, max] of [[100, 100], [150, 100], [0, 0], [255, 255], [51, 204]] as const) {
      const w = channelWindow({ min, max, gamma: 1 });
      for (let v = 0; v < 256; v += 1) expect(applyWindow(v / 255, w)).toBeCloseTo(displayValue(v, min, max, 1), 5);
    }
  });

  it("ramps opacity smoothly from clear to the density", () => {
    expect(sampleAlpha(0, 0.8)).toBe(0);
    expect(sampleAlpha(1, 0.8)).toBeCloseTo(0.8);
    expect(sampleAlpha(0.5, 1)).toBeCloseTo(0.5);
    expect(sampleAlpha(0.25, 1)).toBeLessThan(0.25); // faint haze stays clearer than linear
  });

  it("makes opacity independent of the step size", () => {
    const a = 0.3;
    expect(correctAlpha(a, 1, 1)).toBeCloseTo(a);
    const half = correctAlpha(a, 0.5, 1);
    // two half steps compose to one full step
    expect(1 - (1 - half) ** 2).toBeCloseTo(a);
  });

  it("picks at most three visible channels", () => {
    const vis = (v: boolean) => ({ visible: v });
    expect(drawnChannels([vis(true), vis(false), vis(true), vis(true), vis(true)])).toEqual([0, 2, 3]);
    expect(drawnChannels([vis(false)])).toEqual([]);
  });
});

describe("quality", () => {
  it("uses fewer samples while moving, never too few", () => {
    expect(stepsFor("best", false)).toBe(QUALITY_SPEC.best.steps);
    expect(stepsFor("best", true)).toBeLessThan(QUALITY_SPEC.best.steps);
    expect(stepsFor("fast", true)).toBeGreaterThanOrEqual(64);
  });

  it("drops one level after two slow finished frames, never below Fast", () => {
    let r = adaptQuality({ slowFrames: 0 }, "best", 60);
    expect(r.drop).toBeNull();
    r = adaptQuality(r.state, "best", 60);
    expect(r.drop).toBe("balanced");
    expect(r.state.slowFrames).toBe(0);
    // a fast frame resets the count
    r = adaptQuality({ slowFrames: 1 }, "balanced", 12);
    expect(r).toEqual({ state: { slowFrames: 0 }, drop: null });
    r = adaptQuality({ slowFrames: 5 }, "fast", 90);
    expect(r.drop).toBeNull();
  });
});
