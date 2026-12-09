import { useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActionMenu, Menu } from "./Popover";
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
