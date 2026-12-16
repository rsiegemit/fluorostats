import { render, screen, within } from "@testing-library/react";
import { SizeHistogram } from "./SizeHistogram";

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
});
