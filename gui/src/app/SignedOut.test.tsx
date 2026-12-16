import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ desktop: false, reconnect: vi.fn() }));
vi.mock("@/lib/host", () => ({ host: fake }));

import { SignedOut } from "./SignedOut";

describe("SignedOut", () => {
  it("in a browser, points to the launch link and tries again", () => {
    fake.desktop = false;
    render(<SignedOut />);
    expect(screen.getByRole("heading").textContent).toBe("This window is not connected to FluoroStats");
    fireEvent.click(screen.getByText("Try again"));
    expect(fake.reconnect).toHaveBeenCalledTimes(1);
  });

  it("in the desktop app, speaks of the engine, never of links or a terminal, and restarts it", () => {
    fake.desktop = true;
    const { container } = render(<SignedOut />);
    expect(screen.getByRole("heading").textContent).toBe("FluoroStats’ engine stopped");
    expect(container.textContent).not.toMatch(/link|fluorostats gui|terminal/i);
    fireEvent.click(screen.getByText("Restart engine"));
    expect(fake.reconnect).toHaveBeenCalledTimes(2);
  });
});
