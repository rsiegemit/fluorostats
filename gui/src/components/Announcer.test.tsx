import { act, render, screen } from "@testing-library/react";
import { ANNOUNCE_HOLD_MS, Announcer, announce } from "./Announcer";

describe("the live region", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("says a message, then empties after a few seconds, so a stale one is never read again on another screen", () => {
    render(<Announcer />);
    act(() => announce("Run finished"));
    expect(screen.getByRole("status")).toHaveTextContent("Run finished");
    act(() => vi.advanceTimersByTime(ANNOUNCE_HOLD_MS));
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("empties when the route changes (`location` changes)", () => {
    const { rerender } = render(<Announcer location="/experiment" />);
    act(() => announce("3 of 10 stacks done"));
    act(() => vi.advanceTimersByTime(2000));
    rerender(<Announcer location="/results" />);
    expect(screen.getByRole("status")).toHaveTextContent("");
    // a message that led to the move (a run finishing opens Results) is still said
    act(() => announce("Run finished"));
    rerender(<Announcer location="/results?job=1" />);
    expect(screen.getByRole("status")).toHaveTextContent("Run finished");
  });

  it("keeps a newer message its full time", () => {
    render(<Announcer />);
    act(() => announce("one"));
    act(() => vi.advanceTimersByTime(ANNOUNCE_HOLD_MS - 100));
    act(() => announce("two"));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole("status")).toHaveTextContent("two");
  });
});
