import { countsPath, depthTicks, depthUnit, peakPlane, planeAt, planeFraction, profileSignal } from "./depthColumnModel";

describe("depthUnit", () => {
  it("says depth in the scale bar's unit: pixels when the file records no size, nm below a micrometre, mm from 10 mm", () => {
    expect(depthUnit(110, false)).toEqual({ unit: "µm", per: 1 });
    expect(depthUnit(110, true)).toEqual({ unit: "px", per: 1 });
    // along z with only the z-step missing: its planes, never pixels
    expect(depthUnit(110, true, true)).toEqual({ unit: "slices", per: 1 });
    expect(depthUnit(0.6, false)).toEqual({ unit: "nm", per: 1000 });
    expect(depthUnit(25_000, false)).toEqual({ unit: "mm", per: 0.001 });
    expect(depthUnit(0, false)).toEqual({ unit: "µm", per: 1 });
  });
});

describe("depthTicks", () => {
  it("puts a few round ticks from the top down to the stack's depth", () => {
    expect(depthTicks(110.4)).toEqual([0, 25, 50, 75, 100]);
    expect(depthTicks(480)).toEqual([0, 100, 200, 300, 400]);
    expect(depthTicks(3)).toEqual([0, 1, 2, 3]);
    expect(depthTicks(0)).toEqual([0]);
  });
});

describe("planeAt and planeFraction", () => {
  it("maps a point down the column to a plane and back, clamped", () => {
    expect(planeAt(0, 24)).toBe(0);
    expect(planeAt(1, 24)).toBe(23);
    expect(planeAt(0.5, 24)).toBe(12);
    expect(planeAt(-1, 24)).toBe(0);
    expect(planeAt(2, 24)).toBe(23);
    expect(planeFraction(23, 24)).toBe(1);
    expect(planeFraction(0, 1)).toBe(0);
  });
});

describe("countsPath", () => {
  it("draws the counts out from the left edge, the largest at full width", () => {
    expect(countsPath([0, 2, 1], 100, 10)).toBe("M0,0 L0.00,0.00 L100.00,5.00 L50.00,10.00 L0,10 Z");
  });
  it("draws nothing when nothing was found", () => {
    expect(countsPath([0, 0], 100, 10)).toBeNull();
    expect(countsPath([], 100, 10)).toBeNull();
  });
});

describe("peakPlane", () => {
  it("is the plane with the most found, the first of a tie, or none when nothing was found", () => {
    expect(peakPlane([0, 2, 5, 5, 1])).toBe(2);
    expect(peakPlane([0, 0])).toBeNull();
    expect(peakPlane([])).toBeNull();
  });
});

describe("profileSignal", () => {
  it("is a dye's mean signal per slice, above the blank, for the column beside the image", () => {
    expect(profileSignal({ bg_subtracted: [8, 5, null] })).toEqual([8, 5, 0]);
    expect(profileSignal({ bg_subtracted: [-3, 2] })).toEqual([0, 2]);
  });

  it("places a profile measured from the detected surface at the slices it came from, so the column is never blank", () => {
    // 6 slices of 2 µm, the surface at slice 1 (2 µm): depth 0 is slice 2, the profile's 3 depths fill slices 2–4
    const registered = { depth_um: [0, 2, 4], bg_subtracted: [9, 6, 3] };
    expect(profileSignal(registered, { slices: 6, zStepUm: 2, surfaceUm: 2 })).toEqual([0, 0, 9, 6, 3, 0]);
    // a profile from the first slice, as long as the stack, is the stack's own
    expect(profileSignal({ depth_um: [0, 2, 4], bg_subtracted: [9, 6, 3] }, { slices: 3, zStepUm: 2, surfaceUm: null })).toEqual([9, 6, 3]);
  });
});
