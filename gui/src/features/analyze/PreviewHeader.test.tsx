import { render, screen } from "@testing-library/react";
import { PreviewHeader } from "./PreviewHeader";
import type { usePreview } from "./usePreview";

const preview = (computing: boolean) => ({ result: null, computing, startedAt: null, expected: null, timed: false, update: () => {} }) as unknown as ReturnType<typeof usePreview>;

describe("a preview that failed (r14 walk-3 L-k)", () => {
  it("says why once, with no row of numbers it has none of", () => {
    render(<PreviewHeader id="viability" preview={preview(false)} error={{ message: "No live or dead dye in this stack's channels.", fix: "Choose the channels." }} paused={null} change={null} />);
    expect(document.body.textContent).toContain("No live or dead dye in this stack's channels.");
    expect(screen.queryByRole("definition")).toBeNull();
    expect(screen.queryByText(/Not measured/)).toBeNull();
  });

  it("shows placeholders, never 'Not measured', while a folder listing is still awaited (r37 desktop-window N1)", () => {
    render(<PreviewHeader id="viability" preview={preview(false)} error={null} paused="Waiting for macOS to let FluoroStats read this folder…" change={null} />);
    expect(screen.getByText("Waiting for macOS to let FluoroStats read this folder…")).toBeInTheDocument();
    expect(screen.queryByText(/Not measured/)).toBeNull();
  });

  it("shows the numbers again while the next preview computes", () => {
    render(<PreviewHeader id="viability" preview={preview(true)} error={null} paused={null} change={null} />);
    expect(screen.getByLabelText("Live results")).toBeInTheDocument();
  });
});
