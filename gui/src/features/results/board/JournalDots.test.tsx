import { fireEvent, render } from "@testing-library/react";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { JournalDots } from "./JournalDots";

const metric = { column: "density_per_mm3", label: "Structures per mm³", unit: "", format: "number", help: "" } as MetricSpec;
const group = (name: string, series: number, values: number[]): StripGroup => ({
  name,
  series,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })) as StripGroup["points"],
  mean: values.reduce((a, b) => a + b, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});
const groups = [group("GelMA", 0, [10, 12, 14]), group("ALMA 1%", 1, [400, 480, 520])];
const names = (c: HTMLElement) => [...c.querySelectorAll("text")].map((t) => t.textContent).filter((t) => t === "●GelMA" || t === "GelMA");

describe("the journal dot chart's condition names", () => {
  it("carry a colour dot on screen", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(names(container)).toEqual(["●GelMA"]);
  });

  it("are plain on an exported figure, where the column's place says the condition", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} figure={{ axisTitle: "Structures per mm³", fontPx: 9 }} />);
    expect(names(container)).toEqual(["GelMA"]);
  });
});

describe("the journal dot chart by keyboard and screen reader", () => {
  it("is a group with one tab stop, its samples named without repeating the condition, the arrows moving between them", () => {
    const { container, getByRole } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(getByRole("group", { name: /^Structures per mm³\. GelMA: mean 12\.0, 3 samples/ })).toBeTruthy();
    const dots = [...container.querySelectorAll<SVGElement>("[data-dot]")];
    expect(dots.map((d) => d.getAttribute("tabindex"))).toEqual(["0", "-1", "-1", "-1", "-1", "-1"]);
    expect(dots[0]!.getAttribute("aria-label")).toBe("1, GelMA: 10.0 per mm³");
    dots[0]!.focus();
    fireEvent.keyDown(dots[0]!, { key: "ArrowRight" });
    expect(dots[1]!.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(dots[1]!, { key: "End" });
    expect(dots[5]!.getAttribute("tabindex")).toBe("0");
  });

  it("keys a hollow dot when it draws an extra field, and counts on short lines", () => {
    const extra: StripGroup = { ...groups[0]!, points: [...groups[0]!.points, { label: "GelMA 1b", value: 30, aux: true }], nAux: 1 };
    const { container } = render(<JournalDots metric={metric} groups={[extra, groups[1]!]} control={null} height={300} width={400} />);
    expect(container.textContent).toContain("extra field: drawn, not in the means or tests");
    expect([...container.querySelectorAll("tspan")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["3 samples", "+1 extra"]));
  });
});

describe("the journal dot chart with many conditions", () => {
  // fifteen conditions of two samples, their means close together: as on a crowded board
  const many = Array.from({ length: 15 }, (_, i) => group(`Group ${i + 1}`, i, [3000 + i * 7, 3100 + i * 7]));

  it("writes each mean's value or keeps it in its bar's tooltip, and says the counts once, in words", () => {
    const { container } = render(<JournalDots metric={metric} groups={many} control={null} height={300} width={400} />);
    const values = [...container.querySelectorAll("text")].filter((t) => /(^|\s)meanValue(\s|$)/.test(t.getAttribute("class") ?? ""));
    const tipped = [...container.querySelectorAll("line title")].filter((t) => t.textContent?.startsWith("Mean "));
    expect(values.length).toBeGreaterThan(0);
    expect(values.length + tipped.length).toBe(many.length);
    const words = container.textContent ?? "";
    expect(words).toContain("2 samples in each condition");
    expect(words).not.toMatch(/n = /);
  });
});
