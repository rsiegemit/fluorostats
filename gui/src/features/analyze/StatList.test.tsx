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
});
