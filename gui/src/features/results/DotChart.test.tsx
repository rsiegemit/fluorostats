import { render } from "@testing-library/react";
import { DotChart, noteLines } from "./DotChart";

describe("a dot chart's notes", () => {
  it("break after a comma onto at most three lines, the statistic at the end whole", () => {
    const note = "bias 0.012 (p = 0.27 against the Bonferroni level 0.0083), 95% CI −0.004 to 0.011";
    const lines = noteLines(note, 60);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.at(-1)).toBe("95% CI −0.004 to 0.011");
  });
  it("read with a space between their lines, never \"0.004,95% CI\"", () => {
    const { container } = render(
      <DotChart
        ariaLabel="ranking"
        axis={{ title: "ρ", format: "number" }}
        rows={[{ key: "a", label: "Clustering", value: 0.5, note: "0.31 (p = 0.27 against the Bonferroni level), 95% CI −0.004 to 0.011" }]}
      />,
    );
    expect(container.querySelector("svg")?.textContent ?? "").not.toMatch(/,\S/);
  });
});

// design r1 L5: a sweep of "In the largest piece (%)" read to 110 beside a mean of 99 %
describe("a dot chart of shares", () => {
  const ticksOf = (container: HTMLElement) => [...container.querySelectorAll("text")].map((t) => Number((t.textContent ?? "").replace("−", "-"))).filter((n) => Number.isFinite(n));
  const chart = (rows: { key: string; label: string; value: number; low: number; high: number }[], format: "percent" | "number") => render(<DotChart ariaLabel="shares" axis={{ title: "In the largest piece, mean ± SEM", format }} rows={rows} />);
  const near = [
    { key: "a", label: "A", value: 0.99, low: 0.95, high: 1.03 },
    { key: "b", label: "B", value: 0.9, low: 0.84, high: 0.96 },
  ];
  it("ends its axis at 100 %, though a mean ± SEM runs past it, and draws that interval to the end", () => {
    const { container } = chart(near, "percent");
    expect(Math.max(...ticksOf(container))).toBeLessThanOrEqual(100);
    const lines = [...container.querySelectorAll("line")].map((l) => Math.max(Number(l.getAttribute("x1")), Number(l.getAttribute("x2"))));
    const edge = Math.max(...[...container.querySelectorAll("line")].filter((l) => l.getAttribute("y1") !== l.getAttribute("y2")).map((l) => Number(l.getAttribute("x1"))));
    expect(Math.max(...lines)).toBeLessThanOrEqual(edge + 0.5);
  });
  it("leaves a measure that is no share to run as far as its values do", () => {
    const { container } = chart(near.map((r) => ({ ...r, value: r.value * 100, low: r.low * 100, high: r.high * 100 })), "number");
    expect(Math.max(...ticksOf(container))).toBeGreaterThan(100);
  });
});

describe("a dot chart in the board's notation (r14 walk-6 N4)", () => {
  it("writes its ticks as the board does, \"100 k\", never \"100,000\"", () => {
    const { container } = render(
      <DotChart
        ariaLabel="means"
        axis={{ title: "AUC", format: "number", numbers: { div: 1e3, suffix: "k", decimals: -1 } }}
        rows={[
          { key: "a", label: "1. A", value: 120_000 },
          { key: "b", label: "2. B", value: 480_000 },
        ]}
      />,
    );
    const ticks = [...container.querySelectorAll("text")].map((t) => t.textContent ?? "");
    expect(ticks).toContain("200 k");
    expect(ticks.join(" ")).not.toMatch(/\d{3},\d{3}/);
  });
});
