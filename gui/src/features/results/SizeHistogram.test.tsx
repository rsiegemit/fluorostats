import { render, screen, within } from "@testing-library/react";
import { countTicks, SizeHistogram } from "./SizeHistogram";
import { histStart } from "./ObjectsView";

describe("SizeHistogram", () => {
  it("gives each condition's median diameter to three significant figures, trailing zero kept", () => {
    const groups = [
      { name: "Gel A", series: 0, values: [38.98, 39.02], excluded: 0 },
      { name: "Gel B", series: 1, values: [47.6, 48.1, 52], excluded: 0 },
    ];
    render(<SizeHistogram groups={groups} threshold={40} unit="µm" />);
    const table = screen.getByRole("table");
    expect(within(table).getByRole("row", { name: /Gel A/ })).toHaveTextContent("39.0");
    expect(within(table).getByRole("row", { name: /Gel B/ })).toHaveTextContent("48.1");
  });

  // a name too long for the row is cut after a whole word, as a run's is on Home, never in the middle of one
  it("cuts a long condition's name after a whole word", () => {
    const groups = [{ name: "Hydrogel permabilities deep", series: 0, values: [10, 20, 30], excluded: 0 }];
    const { container } = render(<SizeHistogram groups={groups} threshold={null} unit="µm" />);
    expect(container.querySelector("svg text[class*=category]")?.textContent).toBe("Hydrogel…");
  });

  it("writes the size threshold's label leftward when the line is near the chart's right edge, so it is never clipped", () => {
    const groups = [{ name: "Gel A", series: 0, values: [10, 20, 30, 40, 50], excluded: 0 }];
    const label = (threshold: number) => {
      const { container, unmount } = render(<SizeHistogram groups={groups} threshold={threshold} unit="µm" />);
      const text = [...container.querySelectorAll("text")].find((t) => t.textContent?.startsWith("Large"))!;
      const anchor = text.getAttribute("text-anchor");
      unmount();
      return anchor;
    };
    expect(label(48)).toBe("end");
    expect(label(12)).toBe("start");
  });

  it("gives each row a count axis, its tallest bar's count, and says what the bars count (design r3 R3-13)", () => {
    const groups = [{ name: "HT29", series: 0, values: [5, 5.2, 5.4, 9, 9.1, 9.2, 9.3, 10], excluded: 0 }];
    const { container } = render(<SizeHistogram groups={groups} threshold={null} unit="µm" words={{ title: "Object diameter", things: "objects", measure: "Diameter", empty: "" }} start={histStart("eq_diameter_um")} />);
    const texts = [...container.querySelectorAll("text")].map((t) => t.textContent);
    expect(texts).toContain("Objects per bar");
    // a diameter's axis starts at a round step under its smallest object, never at 0 with empty µm before it
    // the diameter axis's ticks (centred under it), not the count axis's (0, its middle and its top)
    const ticks = [...container.querySelectorAll("text[text-anchor='middle']")].map((t) => t.textContent).filter((t) => /^\d+(\.\d+)?$/.test(t ?? "")).map(Number);
    expect(Math.min(...ticks)).toBeGreaterThan(0);
    expect(Math.max(...ticks)).toBeGreaterThanOrEqual(4);
    expect(histStart("elongation")).toBe(1);
    // one object has no range to start at: its bar is drawn from 0, never "no value"
    const { container: lone } = render(<SizeHistogram groups={[{ name: "One", series: 0, values: [61.6], excluded: 0 }]} threshold={null} unit="µm" start={histStart("eq_diameter_um")} />);
    expect(lone.querySelectorAll("rect")).not.toHaveLength(0);
  });

  it("gives each row's count axis 0, a middle and its tallest count (design r5 R4-7)", () => {
    expect(countTicks(632)).toEqual([0, 316, 632]);
    expect(countTicks(1)).toEqual([0, 1]);
    expect(countTicks(0)).toEqual([0, 1]);
  });
});
