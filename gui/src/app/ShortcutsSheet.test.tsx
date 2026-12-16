import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { host } from "@/lib/host";
import { SHORTCUTS, SHORTCUT_GROUPS, ariaKeys, capOf } from "@/lib/shortcuts";
import { ShortcutsButton } from "./ShortcutsSheet";

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

describe("the shortcuts sheet", () => {
  it('opens from the "?" button and lists every shortcut in the registry', async () => {
    const user = userEvent.setup();
    render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const sheet = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    for (const g of SHORTCUT_GROUPS) {
      const group = within(sheet).getByRole("region", { name: g.title });
      for (const id of g.items) expect(within(group).getByText(SHORTCUTS[id].label)).toBeInTheDocument();
    }
    const listed = SHORTCUT_GROUPS.flatMap((g) => g.items);
    expect(new Set(listed)).toEqual(new Set(Object.keys(SHORTCUTS)));
  });

  it('opens on "?" but not while typing, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Name" />
        <ShortcutsButton />
      </>,
    );
    await user.click(screen.getByRole("textbox", { name: "Name" }));
    await user.keyboard("?");
    expect(screen.queryByRole("dialog")).toBeNull();
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("?");
    const sheet = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    within(sheet).getByRole("button", { name: "Close" }).focus(); // a browser moves focus into a modal; jsdom does not
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists the desktop app's menu bar keys only there, the window's zoom apart from the image's", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    expect(screen.queryByRole("region", { name: "Menu bar" })).toBeNull();
    unmount();
    const desktop = vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const menu = screen.getByRole("region", { name: "Menu bar" });
    expect(within(menu).getByText("View › Zoom In")).toBeInTheDocument();
    expect(within(menu).getByText("File › Run Experiment")).toBeInTheDocument();
    expect(screen.getByText("Zoom the image in")).toBeInTheDocument();
    desktop.mockRestore();
  });

  it("names Go to by the menu's keys first in the desktop app, and lists each keys once: never a menu command the sheet already lists", async () => {
    const user = userEvent.setup();
    const desktop = vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const anywhere = screen.getByRole("region", { name: "Anywhere" });
    const row = within(anywhere).getByText("Go to Experiment").closest("li")!;
    expect(row.textContent).toMatch(/^Go to Experiment(⌘|Ctrl)2orGthenX$/);
    expect(within(anywhere).getByText("Find a stack or command")).toBeInTheDocument();
    const menu = within(screen.getByRole("region", { name: "Menu bar" }));
    // ⌘K, ⌘, and ⌘? are listed once, in Anywhere; the menu's own commands stay
    expect(menu.queryByText("View › Find Stack or Command…")).toBeNull();
    expect(menu.queryByText(/› Settings…$/)).toBeNull();
    expect(menu.queryByText("Help › FluoroStats Help")).toBeNull();
    expect(within(anywhere).getByText("Help")).toBeInTheDocument();
    expect(menu.getByText("View › Show Library")).toBeInTheDocument();
    desktop.mockRestore();
  });

  it("calls ⌘? the Help menu's search in the Mac app, where macOS keeps it, and Help elsewhere (r13 desktop X4)", async () => {
    const user = userEvent.setup();
    const desktop = vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    const platform = vi.spyOn(host, "platform", "get").mockReturnValue("mac");
    const { unmount } = render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const anywhere = within(screen.getByRole("region", { name: "Anywhere" }));
    expect(anywhere.getByText("Search the Help menu")).toBeInTheDocument();
    expect(anywhere.queryByText("Help")).toBeNull();
    unmount();
    platform.mockReturnValue("windows");
    render(<ShortcutsButton />);
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    expect(within(screen.getByRole("region", { name: "Anywhere" })).getByText("Help")).toBeInTheDocument();
    platform.mockRestore();
    desktop.mockRestore();
  });
});

describe("shortcut keys", () => {
  it("show ⌘ on a Mac and Ctrl elsewhere, and name keys for assistive technology", () => {
    expect(capOf("mod", true)).toBe("⌘");
    expect(capOf("mod", false)).toBe("Ctrl");
    expect(ariaKeys("palette", true)).toBe("Meta+K");
    expect(ariaKeys("palette", false)).toBe("Control+K");
    expect(ariaKeys("goResults", true)).toBe("G R");
    expect(ariaKeys("deeper", true)).toBe("ArrowDown");
  });
});
