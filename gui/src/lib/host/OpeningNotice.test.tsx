import { act, render, screen } from "@testing-library/react";
import { useApp } from "@/app/store";
import { OpeningNotice } from "./OpeningNotice";
import { SLOW_LISTING_MS, waitingFor } from "./openPaths";

vi.mock("./index", () => ({ host: { platform: "mac" } }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => useApp.getState().setOpening(null));
  vi.useRealTimers();
});

describe("the notice for a folder the system has not let the app read yet (r37 desktop-window N1)", () => {
  it("says nothing at first, then what it waits for and where that is allowed, and goes once the folder is open", () => {
    render(<OpeningNotice />);
    act(() => useApp.getState().setOpening("/Users/me/Downloads/Set A"));
    act(() => void vi.advanceTimersByTime(SLOW_LISTING_MS - 1));
    expect(screen.queryByText(/Waiting for/)).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    const line = screen.getByText(/Waiting for macOS to let FluoroStats read “Set A”…/);
    expect(line.textContent).toContain("System Settings › Privacy & Security › Files and Folders");
    act(() => useApp.getState().setOpening(null));
    expect(screen.queryByText(/Waiting for/)).toBeNull();
  });

  it("starts the count again for the next folder", () => {
    render(<OpeningNotice />);
    act(() => useApp.getState().setOpening("/a/one"));
    act(() => void vi.advanceTimersByTime(SLOW_LISTING_MS));
    expect(screen.getByText(/“one”/)).toBeInTheDocument();
    act(() => useApp.getState().setOpening(null));
    act(() => useApp.getState().setOpening("/a/two"));
    expect(screen.queryByText(/Waiting for/)).toBeNull();
  });
});

describe("what a read waits for", () => {
  it("names macOS on a Mac and the system elsewhere", () => {
    expect(waitingFor("mac", "this folder")).toBe("Waiting for macOS to let FluoroStats read this folder…");
    expect(waitingFor("windows", "this folder")).toBe("Waiting for the system to let FluoroStats read this folder…");
  });
});
