import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { SkipLink, useSkipTo } from "./SkipLink";

function Names({ go }: { go: () => void }) {
  useSkipTo("Skip to Run", go);
  return null;
}

describe("SkipLink", () => {
  it("goes to the workspace's title when no workspace names a place", () => {
    render(
      <>
        <SkipLink />
        <main>
          <h1>Results</h1>
        </main>
      </>,
    );
    // jsdom lays nothing out: say the title is shown
    const title = screen.getByRole("heading", { name: "Results" });
    title.getClientRects = () => [new DOMRect(0, 0, 1, 1)] as unknown as DOMRectList;
    fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
    expect(title).toHaveFocus();
  });

  it("goes where the workspace names, under its words, and is the general link again once it is gone", () => {
    const go = vi.fn();
    const { rerender } = render(
      <>
        <SkipLink />
        <Names go={go} />
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Skip to Run" }));
    expect(go).toHaveBeenCalledOnce();
    rerender(<SkipLink />);
    expect(screen.getByRole("link", { name: "Skip to content" })).toBeInTheDocument();
  });
});
