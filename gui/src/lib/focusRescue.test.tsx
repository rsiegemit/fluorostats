import { useState } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFocusRescue, landOnView } from "./focusRescue";

function Fill() {
  const [filled, setFilled] = useState(false);
  return (
    <main>
      <section>
        <h1>Conditions</h1>
        {filled ? <p>Two conditions</p> : <button onClick={() => setFilled(true)}>Fill from the folder</button>}
      </section>
    </main>
  );
}

describe("focus rescue", () => {
  let uninstall: () => void;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    uninstall = installFocusRescue();
  });
  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  it("lands on the nearest heading when the focused control goes away", async () => {
    render(<Fill />);
    // jsdom lays nothing out: every heading counts as shown
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    screen.getByRole("button").focus();
    await userEvent.keyboard("{Enter}");
    await act(async () => void vi.runAllTimers());
    const heading = screen.getByRole("heading", { name: "Conditions" });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute("tabindex", "-1");
  });

  it("lands on the nearest heading when the focused control is disabled under it (Run, Stop)", async () => {
    render(
      <main>
        <h2>Running</h2>
        <button>Stop the run</button>
      </main>,
    );
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    const button = screen.getByRole("button");
    button.focus();
    // what an engine that drops focus from a control as it is disabled does
    button.blur();
    button.setAttribute("disabled", "");
    await act(async () => void vi.runAllTimers());
    expect(screen.getByRole("heading", { name: "Running" })).toHaveFocus();
  });

  it("lands a new view's title after a route change of the workspace's own, unless a dialog is open", async () => {
    render(
      <main>
        <h3>Settings</h3>
        <h1>Measuring 4 stacks</h1>
      </main>,
    );
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    screen.getByRole("heading", { name: "Settings" }).setAttribute("tabindex", "-1");
    screen.getByRole("heading", { name: "Settings" }).focus();
    landOnView();
    expect(screen.getByRole("heading", { name: "Settings" })).toHaveFocus();
    landOnView(true);
    expect(screen.getByRole("heading", { name: "Measuring 4 stacks" })).toHaveFocus();
  });

  it("leaves focus alone when it moved away on purpose", async () => {
    render(<Fill />);
    const button = screen.getByRole("button");
    button.focus();
    button.blur();
    await act(async () => void vi.runAllTimers());
    expect(document.body).toHaveFocus();
  });
});

// WCAG 2.4.3: a screen drawn anew under the focus (the stacks of an experiment arriving) gives the focus back to the same control
describe("a control drawn again", () => {
  let uninstall: () => void;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    uninstall = installFocusRescue();
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
  });
  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  // what the page does after a change is a mutation callback (a microtask) and then timers: both, in that order
  const settle = (ms: number) =>
    act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(ms);
    });

  function Column({ drawn, id = "setting-channel" }: { drawn: boolean; id?: string }) {
    return (
      <main>
        <h2>Analysis</h2>
        {drawn && (
          <section>
            <select id={id} aria-label="Signal channel" />
            <select id="setting-surface" aria-label="Sample surface" />
          </section>
        )}
      </main>
    );
  }

  it("has the focus back when it is drawn again within a moment, from the heading the rescue chose", async () => {
    const { rerender } = render(<Column drawn />);
    screen.getByRole("combobox", { name: "Signal channel" }).focus();
    rerender(<Column drawn={false} />);
    await settle(50);
    expect(screen.getByRole("heading", { name: "Analysis" })).toHaveFocus();
    rerender(<Column drawn />);
    await settle(10);
    expect(screen.getByRole("combobox", { name: "Signal channel" })).toHaveFocus();
  });

  it("has it back when it is drawn again in the same step that took it away", async () => {
    const { rerender } = render(<Column drawn id="setting-channel" />);
    screen.getByRole("combobox", { name: "Signal channel" }).focus();
    // another key, so React draws the section anew in one commit
    rerender(<Column drawn={false} />);
    rerender(<Column drawn />);
    await settle(10);
    expect(screen.getByRole("combobox", { name: "Signal channel" })).toHaveFocus();
  });

  it("does not take the focus from where the person has moved it meanwhile, nor after too long, nor for another control", async () => {
    const { rerender } = render(<Column drawn />);
    screen.getByRole("combobox", { name: "Signal channel" }).focus();
    rerender(<Column drawn={false} />);
    await settle(50);
    await userEvent.keyboard("{Tab}");
    rerender(<Column drawn />);
    await settle(10);
    expect(screen.getByRole("combobox", { name: "Signal channel" })).not.toHaveFocus();
    // too long after
    screen.getByRole("combobox", { name: "Sample surface" }).focus();
    rerender(<Column drawn={false} />);
    await settle(5000);
    rerender(<Column drawn />);
    await settle(10);
    expect(screen.getByRole("combobox", { name: "Sample surface" })).not.toHaveFocus();
  });
});
