import { stepPath } from "./PlanCurve";

describe("the plan curve", () => {
  it("steps from one sample size to the next instead of sloping between them", () => {
    const d = stepPath(
      [
        { n: 3, power: 0 },
        { n: 4, power: 1 },
        { n: 5, power: 1 },
      ],
      (n) => n * 10,
      (p) => 100 - p * 100,
    );
    // flat at 0 % until 4 samples, then straight up: no diagonal from 3 to 4
    expect(d).toBe("M30,100L40,100L40,0L50,0L50,0");
  });
});
