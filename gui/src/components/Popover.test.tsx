import { useEffect, useRef, useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActionMenu, Menu, Popover } from "./Popover";
import { placePopover } from "./usePopover";
import { Dialog } from "./Dialog";

function Picker() {
  const [v, setV] = useState<"a" | "b" | "c">("b");
  return (
    <Menu
      label="Analysis"
      value={v}
      onChange={setV}
      items={[
        { value: "a", label: "Apples" },
        { value: "b", label: "Bananas" },
        { value: "c", label: "Cherries" },
      ]}
    />
  );
}

describe("Menu", () => {
  // r37 walk F-1: a menu whose value is none of its items (the analysis not yet known) said "Analysis: , Change"
  it("is named by its label alone while no item is chosen, never with an empty name after the colon", () => {
    render(<Menu label="Analysis" value="" onChange={vi.fn()} items={[{ value: "a", label: "Apples" }]}>Change</Menu>);
    expect(screen.getByRole("button", { name: "Analysis, Change" })).toBeInTheDocument();
  });

  it("focuses the checked item on open, moves with the arrows, Home, End and letters", async () => {
    render(<Picker />);
    await userEvent.click(screen.getByRole("button", { name: "Analysis: Bananas" }));
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Bananas" })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Cherries" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Apples" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("menuitemradio", { name: "Cherries" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("menuitemradio", { name: "Apples" })).toHaveFocus();
    await userEvent.keyboard("b");
    expect(screen.getByRole("menuitemradio", { name: "Bananas" })).toHaveFocus();
  });

  it("keeps a choice that does not fit in the arrow order, heard as unavailable, and choosing it does nothing (r13 a11y L9)", async () => {
    const onChange = vi.fn();
    render(
      <Menu
        label="Analysis"
        value="a"
        onChange={onChange}
        items={[
          { value: "a", label: "Apples" },
          { value: "b", label: "Bananas (needs 2D images)", disabled: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Analysis: Apples" }));
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Apples" })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    const unfit = screen.getByRole("menuitemradio", { name: "Bananas (needs 2D images)" });
    expect(unfit).toHaveFocus();
    expect(unfit).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Enter}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("Escape and Tab close it back to its trigger", async () => {
    render(<Picker />);
    const trigger = screen.getByRole("button", { name: "Analysis: Bananas" });
    await userEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Bananas" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("menuitemradio", { name: "Bananas" })).toHaveFocus());
    await userEvent.keyboard("{Tab}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

function WithDialog() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionMenu label="More" text="More" items={[{ key: "x", label: "Export…", onSelect: () => setOpen(true) }]} />
      {open && (
        <Dialog title="Export" onClose={() => setOpen(false)}>
          body
        </Dialog>
      )}
    </>
  );
}

describe("ActionMenu", () => {
  it("focuses its first item, and a dialog an item opened hands focus back to the trigger", async () => {
    // jsdom has no <dialog> methods
    HTMLDialogElement.prototype.showModal ??= vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close ??= vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<WithDialog />);
    const trigger = screen.getByRole("button", { name: "More" });
    await userEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Export…" })).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    act(() => void vi.runAllTimers());
    expect(trigger).toHaveFocus();
    vi.useRealTimers();
  });
});

describe("placePopover", () => {
  const view = { width: 1440, height: 900 };
  const rect = (top: number, right: number, h = 24) => ({ top, bottom: top + h, right });

  it("hangs below its anchor, right edges aligned, when it fits", () => {
    expect(placePopover(rect(100, 1000), { width: 200, height: 150 }, view)).toEqual({ top: 130, right: 440 });
  });

  it("flips above an anchor near the bottom of the window", () => {
    // a fourth condition's blank: its last item would sit below a 900 px window
    expect(placePopover(rect(820, 1000), { width: 200, height: 120 }, view)).toEqual({ top: 820 - 6 - 120, right: 440 });
  });

  it("shifts into the window when it fits neither below nor above", () => {
    expect(placePopover(rect(400, 1000), { width: 200, height: 600 }, { width: 1440, height: 800 })).toEqual({ top: 192, right: 440 });
  });

  it("keeps a wide panel off the left edge", () => {
    expect(placePopover(rect(100, 150), { width: 300, height: 100 }, view)).toEqual({ top: 130, right: 1440 - 8 - 300 });
  });
});

/** A stack tile with its "Leave out" button first and a menu whose close puts focus back on the tile. */
function Tile() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  // opened once the tile is on the page, as a right-click opens it
  useEffect(() => setOpen(true), []);
  const close = () => {
    setOpen(false);
    anchor.current?.querySelector<HTMLElement>("[role=button]")?.focus();
  };
  return (
    <div ref={anchor}>
      <button type="button">Leave out</button>
      <div role="button" tabIndex={0}>
        Tile
      </div>
      {open && (
        <Popover anchor={anchor} onClose={close} label="Tile actions" role="menu">
          <button type="button" role="menuitem">
            Open
          </button>
        </Popover>
      )}
    </div>
  );
}

function Chooser() {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={anchor} onClick={() => setOpen(true)}>
        Blank of A
      </button>
      <button>After</button>
      {open && (
        <Popover anchor={anchor} label="Blanks" onClose={() => setOpen(false)}>
          <label>
            <input type="checkbox" /> one
          </label>
          <label>
            <input type="checkbox" /> two
          </label>
          <button disabled>Nothing</button>
        </Popover>
      )}
    </>
  );
}

describe("a dialog popover", () => {
  it("Tab walks its controls, then past the last (or Shift+Tab past the first) closes it back to its trigger", async () => {
    render(<Chooser />);
    const trigger = screen.getByRole("button", { name: "Blank of A" });
    await userEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "one" })).toHaveFocus());
    await userEvent.keyboard("{Tab}");
    expect(screen.getByRole("checkbox", { name: "two" })).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "one" })).toHaveFocus());
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

describe("closing a popover", () => {
  it.each(["{Escape}", "{Tab}"])("with %s leaves focus where its close put it in the anchor, not on the anchor's first button", async (key) => {
    render(<Tile />);
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Open" })).toHaveFocus());
    await userEvent.keyboard(key);
    expect(screen.getByRole("button", { name: "Tile" })).toHaveFocus();
  });
});
