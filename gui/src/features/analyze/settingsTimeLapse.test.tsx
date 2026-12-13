import { render, screen } from "@testing-library/react";
import type { Analysis } from "@/api/types";
import { SettingsSection } from "./SettingsSection";

const time = { name: "time_points", label: "Time-lapse files", help: "", kind: "choice", default: "first", min: null, max: null, step: null, unit: null, choices: ["first", "max", "each"], choice_labels: null, advanced: false, invert: false };
const fit = { name: "fit_offset", label: "Fit a background floor", help: "", kind: "boolean", default: false, min: null, max: null, step: null, unit: null, choices: null, choice_labels: null, advanced: false, invert: false };
const DEPTH = { id: "depth", title: "Dye penetration with depth", summary: "", input: "manifest", needs: "", uses_blank: false, previewable: false, tested_metrics: [], params: [time, fit] } as unknown as Analysis;

const show = (timePoints: number) =>
  render(<SettingsSection analysis={DEPTH} values={{}} onChange={vi.fn()} stackPath="/d/s.tif" blank={null} onBlankChange={vi.fn()} channels={[]} onReset={vi.fn()} timePoints={timePoints} />);

// r15 timecourse L11: Explore offered "Time-lapse files" on a stack of one time point
describe("Explore's settings", () => {
  it("offer how to read a time-lapse only for a stack that has time points", () => {
    const { unmount } = show(1);
    expect(screen.queryByText("Time-lapse files")).toBeNull();
    expect(screen.getByText("Fit a background floor")).toBeInTheDocument();
    unmount();
    show(3);
    expect(screen.getByText("Time-lapse files")).toBeInTheDocument();
  });
});
