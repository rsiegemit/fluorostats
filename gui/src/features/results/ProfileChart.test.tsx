import { render } from "@testing-library/react";
import { endLabels, ProfileChart, profileDomains } from "./ProfileChart";

const pt = (depth: number, mean: number, sem: number | null = null) => ({ depth, mean, sem });

describe("a profile chart", () => {
  it("leaves room above the highest band, so a ± SEM band never runs past the top tick", () => {
    const [, top] = profileDomains([{ name: "A", series: 0, n: 3, points: [pt(0, 1, 0.3), pt(1, 1.2, 0.1)] }]).y;
    expect(top).toBeGreaterThan(1.3);
  });
  it("marks each value of a short series (a sweep's values), not the points of a long depth profile", () => {
    const short = [{ name: "A", series: 0, n: 3, points: [pt(1, 0.2), pt(2, 0.3), pt(3, 0.25)] }];
    const { container, rerender } = render(<ProfileChart series={short} axis="Share" />);
    expect(container.querySelectorAll("[data-value-mark]")).toHaveLength(3);
    const long = [{ name: "A", series: 0, n: 3, points: Array.from({ length: 60 }, (_, i) => pt(i, i / 60)) }];
    rerender(<ProfileChart series={long} axis="Share" />);
    expect(container.querySelectorAll("[data-value-mark]")).toHaveLength(0);
  });
});

describe("a value of one sample (r10 walk-5 P22)", () => {
  it("is drawn hollow, apart from the means of several", () => {
    const short = [{ name: "A", series: 0, n: 3, points: [{ ...pt(1, 0.2, 0.01), n: 3 }, { ...pt(2, 0.3), n: 1 }, { ...pt(3, 0.25, 0.02), n: 3 }] }];
    const { container } = render(<ProfileChart series={short} axis="Share" />);
    const marks = [...container.querySelectorAll("[data-value-mark]")];
    expect(marks.map((m) => m.hasAttribute("data-one"))).toEqual([false, true, false]);
  });
});

describe("a share's band (r10 injection N7)", () => {
  it("never reaches below 0", () => {
    const share = [{ name: "A", series: 0, n: 3, points: [{ depth: 0, mean: 0.02, sem: 0.05 }, { depth: 1, mean: 0.1, sem: 0.01 }] }];
    expect(profileDomains(share, "percent").y[0]).toBe(0);
    expect(profileDomains(share).y[0]).toBeCloseTo(-0.03);
  });
  // a share's axis read to 110 beside a value of 100 %
  it("never reaches above 100 %, though a plain measure's does", () => {
    const share = [{ name: "A", series: 0, n: 3, points: [{ depth: 0, mean: 1, sem: 0.02 }, { depth: 1, mean: 0.9, sem: 0.05 }] }];
    expect(profileDomains(share, "percent").y[1]).toBe(1);
    expect(profileDomains(share).y[1]).toBeGreaterThan(1);
    expect(profileDomains([{ ...share[0]!, points: [{ depth: 0, mean: 0.4, sem: 0.02 }] }], "percent").y[1]).toBeLessThanOrEqual(1);
  });
});

describe("the end labels (design r3 R3-21)", () => {
  it("keep every line's name, moved apart where lines end together, inside the plot", () => {
    const placed = endLabels([{ y: 50 }, { y: 52 }, { y: 120 }], [10, 200]);
    expect(placed.map((e) => e.at)).toEqual([50, 64, 120]);
    // pushed past the foot, the stack moves up as one
    expect(endLabels([{ y: 196 }, { y: 198 }], [10, 200]).map((e) => e.at)).toEqual([186, 200]);
  });
});
