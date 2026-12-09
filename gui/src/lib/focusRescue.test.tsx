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
