import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DepthChart } from "./DepthChart";

const points = [
  { depth: 0, measured: 1, fit: 1 },
  { depth: 2.4, measured: 0.8, fit: 0.82 },
  { depth: 4.8, measured: 0.61, fit: null },
];

describe("DepthChart", () => {
  it("is a slider over the slices, whose value says the depth and the values read there", async () => {
    render(<DepthChart points={points} />);
    const chart = screen.getByRole("slider", { name: /Intensity against depth, 3 slices to 4\.8 µm/ });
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
