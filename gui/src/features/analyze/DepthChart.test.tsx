import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DepthChart, surfaceSlicesUsed } from "./DepthChart";

const points = [
  { depth: 0, measured: 1, fit: 1 },
  { depth: 2.4, measured: 0.8, fit: 0.82 },
  { depth: 4.8, measured: 0.61, fit: null },
];

describe("DepthChart", () => {
  it("says what 1 is on its axis as Methods and the figures do: the mean of the first slices normalised to", () => {
    const { rerender } = render(<DepthChart points={points} nSurface={3} />);
    const caption = screen.getByText(/^Normalised intensity \(1 = mean of the first 3 slices\)/);
    // one text node, so no reader hears a space before the bracket (desktop r46 AX-4)
    expect(caption.childNodes).toHaveLength(1);
    expect(screen.getByText(/^Normalised intensity \(1 = mean of the first 3 slices\)/)).toBeInTheDocument();
    rerender(<DepthChart points={points} nSurface={1} />);
    expect(screen.getByText("Intensity, first slice = 1")).toBeInTheDocument();
    rerender(<DepthChart points={points} />);
    expect(screen.getByText("Intensity, mean of the first slices = 1")).toBeInTheDocument();
  });

  it("names the slices the profile was normalised to on a short stack, as the engine takes them (r15 ood L8)", () => {
    expect([surfaceSlicesUsed(3, 40), surfaceSlicesUsed(3, 4), surfaceSlicesUsed(3, 3), surfaceSlicesUsed(3, 2), surfaceSlicesUsed(3, 1)]).toEqual([3, 3, 2, 1, 1]);
    expect(surfaceSlicesUsed(null, 2)).toBeNull();
    render(<DepthChart points={points} nSurface={surfaceSlicesUsed(3, 3)} />);
    expect(screen.getByText("Intensity, mean of the first 2 slices = 1")).toBeInTheDocument();
  });

  it("is a slider over the slices, whose value says the depth and the values read there", async () => {
    render(<DepthChart points={points} />);
    const chart = screen.getByRole("slider", { name: /Intensity against depth, 3 slices to 4\.80 µm/ });
    expect(chart).toHaveAttribute("aria-valuemin", "0");
    expect(chart).toHaveAttribute("aria-valuemax", "2");
    expect(chart).toHaveAttribute("aria-valuetext", "No slice read yet");
    // the readout is there before the first key, so the first value read is spoken
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");

    chart.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(chart).toHaveAttribute("aria-valuenow", "0");
    expect(chart).toHaveAttribute("aria-valuetext", "0 µm deep, 1 measured, 1 fit");
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("0 µm deep, 1 measured, 1 fit");

    await userEvent.keyboard("{End}");
    expect(chart).toHaveAttribute("aria-valuenow", "2");
    expect(status).toHaveTextContent("4.8 µm deep, 0.61 measured");
    await userEvent.keyboard("{Home}");
    expect(chart).toHaveAttribute("aria-valuenow", "0");
  });
});
