import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

// the commands read every stack of the folder at hand (a library of datasets: hundreds of listings): only an open palette asks
const useCommands = vi.fn(() => []);
vi.mock("./paletteCommands", async (actual) => ({ ...(await actual<typeof import("./paletteCommands")>()), useCommands: () => useCommands() }));

const { CommandPalette } = await import("./CommandPalette");
const { openPalette } = await import("./usePaletteShortcuts");

describe("CommandPalette", () => {
  it("gathers its commands only while it is open", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    render(
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>,
    );
    expect(useCommands).not.toHaveBeenCalled();
    act(() => openPalette());
    expect(useCommands).toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("keeps each stack opened among the recent ones while it is shut (Home's Recent reads them)", async () => {
    const { useApp } = await import("@/app/store");
    const { readRecent } = await import("@/lib/recent");
    render(
      <MemoryRouter>
        <CommandPalette />
      </MemoryRouter>,
    );
    act(() => useApp.getState().openStack("/d/B/b1.tif"));
    expect(readRecent(window.localStorage)).toContain("/d/B/b1.tif");
  });
});
