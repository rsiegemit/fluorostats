import { useState } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFocusRescue } from "./focusRescue";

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

  it("leaves focus alone when it moved away on purpose", async () => {
    render(<Fill />);
    const button = screen.getByRole("button");
    button.focus();
    button.blur();
    await act(async () => void vi.runAllTimers());
    expect(document.body).toHaveFocus();
  });
});
