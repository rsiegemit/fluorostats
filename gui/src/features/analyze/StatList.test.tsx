import { render, screen } from "@testing-library/react";
import { StatList } from "./StatList";

describe("StatList", () => {
  it("says a measured value's caution under it, in words, never only in a tooltip", () => {
    const caution = "Unreliable here: 20× more peaks than dead cells found as blobs, so noise is likely counted.";
    render(<StatList rows={[{ key: "n_dead_maxima", label: "Dead cells (bright peaks)", value: "2,116", caution }]} label="Live and dead" />);
    const row = screen.getByText("Dead cells (bright peaks)").parentElement!;
    expect(row).toHaveTextContent(caution);
    expect(row).toHaveTextContent("2,116");
  });

  it("says a caution several rows share once, under the last of them", () => {
    const caution = "Unreliable here: the signal stands only 2.2 above the noise.";
    const rows = [
      { key: "n_live_maxima", label: "Live cells (bright peaks)", value: "40", caution },
      { key: "n_dead_maxima", label: "Dead cells (bright peaks)", value: "12", caution },
      { key: "viability_maxima", label: "Viability (bright peaks)", value: "77", unit: "%", caution },
      { key: "n_live_cc", label: "Live cells (blobs)", value: "30" },
    ];
    render(<StatList rows={rows} label="Live and dead" />);
    expect(screen.getAllByText(caution)).toHaveLength(1);
    expect(screen.getByText("Viability (bright peaks)").parentElement!).toHaveTextContent(caution);
  });
});
