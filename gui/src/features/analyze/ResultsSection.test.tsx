import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import type { Analysis } from "@/api/types";
import { ResultsSection } from "./ResultsSection";
import type { usePreview } from "./usePreview";

const analysis = { id: "depth", previewable: true } as unknown as Analysis;
const preview = { result: null, computing: false, startedAt: null, expected: null, timed: false, update: () => {} } as unknown as ReturnType<typeof usePreview>;

describe("a warning under Results", () => {
  it("shows its words in plain language and never scrolls the panel itself, which opens on its headline (r38 app-real R1)", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<ResultsSection analysis={analysis} preview={preview} warnings={["a.tif: no z/y/x calibration found. Check voxel_size_um."]} failed={false} requested={false} meta={undefined} />);
    expect(screen.getByRole("status")).toHaveTextContent(/^a\.tif: no z\/y\/x calibration found\. Check “Voxel size/);
    expect(scroll).not.toHaveBeenCalled();
  });
});
