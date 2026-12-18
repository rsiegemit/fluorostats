import { render, screen } from "@testing-library/react";
import { PreviewStatus } from "./PreviewStatus";

const props = { expected: null, failed: false, onUpdate: () => {} };

describe("PreviewStatus", () => {
  it("says a finished preview is up to date, with how long it took on hover only", () => {
    render(<PreviewStatus {...props} startedAt={null} seconds={6.4} hasResult />);
    expect(screen.getByText("Up to date", { exact: true })).toHaveAttribute("title", "The preview took 6.4 s");
    expect(screen.queryByText(/took/)).toBeNull();
  });

  it("counts while it computes, and says it is live before the first result", () => {
    const { rerender } = render(<PreviewStatus {...props} startedAt={Date.now()} seconds={null} hasResult={false} />);
    expect(screen.getByText(/^Computing… \d+ s$/)).not.toHaveAttribute("title");
    rerender(<PreviewStatus {...props} startedAt={null} seconds={null} hasResult={false} />);
    expect(screen.getByText("Live on this stack")).toBeInTheDocument();
  });

  it("says it is slower than last time only once it has run past the time expected, on one short line", () => {
    const { rerender } = render(<PreviewStatus {...props} expected={0} startedAt={Date.now()} seconds={null} hasResult={false} />);
    expect(screen.getByText(/^Computing… 0 s$/)).toBeInTheDocument();
    rerender(<PreviewStatus {...props} expected={2} timed startedAt={Date.now() - 6500} seconds={null} hasResult={false} />);
    expect(screen.getByText(/^Computing… 6 s \(slower than last\)$/)).toBeInTheDocument();
  });

  it("never says slower than last when no preview of the analysis was timed here, only guessed from the stack's size", () => {
    render(<PreviewStatus {...props} expected={2} timed={false} startedAt={Date.now() - 9500} seconds={null} hasResult={false} />);
    expect(screen.getByText(/^Computing… 9 s$/)).toBeInTheDocument();
  });

  // HT-29 with the Dense nuclei preset: 3 min, said as "about 10 s left" from the default settings' preview
  it("says a preview of settings never timed here may take a few minutes once it has run a while, never a time left it has no grounds for", () => {
    const { rerender } = render(<PreviewStatus {...props} expected={null} startedAt={Date.now() - 5000} seconds={null} hasResult />);
    expect(screen.getByText(/^Computing… 5 s$/)).toBeInTheDocument();
    rerender(<PreviewStatus {...props} expected={null} startedAt={Date.now() - 20_500} seconds={null} hasResult />);
    expect(screen.getByText(/^Computing… 20 s, this may take a few minutes$/)).toBeInTheDocument();
  });
});
