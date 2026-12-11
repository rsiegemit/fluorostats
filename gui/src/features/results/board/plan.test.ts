import { describe, expect, it } from "vitest";
import { floorText, SMALL_PILOT_N, pilotCaveat, planFacts, planVerdict } from "./plan";

const curve = [
  { n: 3, power: 0.9 },
  { n: 4, power: 0.97 },
];

describe("a plan from a small pilot", () => {
  it("says honestly that a small pilot is a rough guide, and only then", () => {
    expect(pilotCaveat([3, 5])).toBe("Planned from a small pilot (n = 3–5 per condition): treat this as a rough guide, since a pilot this small tends to overstate power.");
    expect(pilotCaveat([4, 4])).toBe("Planned from a small pilot (n = 4 per condition): treat this as a rough guide, since a pilot this small tends to overstate power.");
    expect(pilotCaveat([SMALL_PILOT_N + 1, 8])).toBeNull();
    expect(pilotCaveat([])).toBeNull();
  });

  it("says “or fewer” when the target is reached already at the smallest size tried", () => {
    expect(planVerdict(curve, 0.8)).toMatch(/^Three or fewer samples per condition would give about an? \d+\u202f% chance of a clear result \(already at the smallest size tried\), if the difference is as large as the one measured\.$/);
    expect(planVerdict(curve, 0.95)).toMatch(/^Four samples per condition would give/);
    expect(planFacts(curve, 0.8, 3, 3)[0]).toEqual({ value: "3 or fewer", label: "samples per condition for 80 %" });
  });
});

describe("why the curve is at 0 for small experiments", () => {
  it("names the smallest exact p and the level it cannot reach", () => {
    const points = [3, 4, 5, 6].map((n) => ({ n, power: n < 6 ? 0 : 1 }));
    expect(floorText(points, 0.05 / 18)).toBe("With 5 per condition or fewer the smallest exact p is 0.0079, not below 0.0028, so no experiment that size can be clear, however large the difference.");
    expect(floorText(points, 0.05)).toBe("With 3 per condition the smallest exact p is 0.1, not below 0.05, so no experiment that size can be clear, however large the difference.");
    expect(floorText([{ n: 6, power: 1 }], 0.05)).toBeNull();
  });
});
