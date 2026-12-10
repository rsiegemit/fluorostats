import { describe, expect, it } from "vitest";
import { SMALL_PILOT_N, pilotCaveat, planFacts, planVerdict } from "./plan";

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
    expect(planVerdict(curve, 0.8)).toBe("Three or fewer samples per condition would give an 80 % chance of a clear result (already at the smallest size tried), if the difference is as large as the one measured.");
    expect(planVerdict(curve, 0.95)).toMatch(/^Four samples per condition would give/);
    expect(planFacts(curve, 0.8, 3, 3)[0]).toEqual({ value: "3 or fewer", label: "samples per condition for 80 %" });
  });
});
