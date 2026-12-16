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

describe("the plan's marked answer", () => {
  it("sits on the curve at that size, not on the target line", async () => {
    const { render } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { PlanCurve } = await import("./PlanCurve");
    const { container } = render(createElement(PlanCurve, { points: [{ n: 5, power: 0 }, { n: 6, power: 1 }], target: 0.8, height: 300 }));
    const curvePoint = [...container.querySelectorAll("circle")].find((c) => c.getAttribute("r") === "3" && c.getAttribute("cx") === container.querySelector("g circle[r='6']")?.getAttribute("cx"));
    expect(curvePoint).toBeDefined();
    expect(container.querySelector("g circle[r='6']")?.getAttribute("cy")).toBe(curvePoint!.getAttribute("cy"));
  });
});
