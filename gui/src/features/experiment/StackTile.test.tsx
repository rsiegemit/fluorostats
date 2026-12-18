import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StackTile } from "./StackTile";

vi.mock("./thumbs", async (orig) => ({ ...(await orig<typeof import("./thumbs")>()), useThumb: () => null }));

const drag = { tile: () => ({}), dragging: null } as unknown as Parameters<typeof StackTile>[0]["drag"];
const noop = () => {};
const tile = (over: Partial<Parameters<typeof StackTile>[0]>) =>
  render(
    <StackTile
      stack={{ id: "s", path: "/d/B/flat.tif", label: null, role: "primary", suggestion: null }}
      shortName="flat"
      selected={false}
      lifted={false}
      slotBefore={false}
      usesExtras={false}
      tabStop
      onFocusPick={noop}
      drag={drag}
      onSelect={noop}
      onMove={noop}
      onExtra={noop}
      onKeep={noop}
      onLabel={noop}
      onLeaveOut={noop}
      onOpen={noop}
      {...over}
    />,
  );

describe("a stack tile's label", () => {
  it("holds the whole label as its value; the short caption is drawn over it, never read out", () => {
    tile({ stack: { id: "s", path: "/d/B/Gel A day 1 (1).tif", label: null, role: "primary", suggestion: null }, shortName: "1" });
    const field = screen.getByRole("textbox", { name: "Label for Gel A day 1 (1).tif" });
    expect(field).toHaveValue("Gel A day 1 (1)");
    expect(screen.getByText("1")).toHaveAttribute("aria-hidden", "true");
    fireEvent.focus(field);
    expect(screen.queryByText("1")).toBeNull();
  });

  // Regression (r33 R33-3): after "Split by file name", stacks of one name in two folders had identical field names
  it("names a field by its folder too where its condition holds two stacks of one file name", () => {
    tile({ stack: { id: "a", path: "/d/Run 1/WT_1.tif", label: null, role: "primary", suggestion: null }, fileName: "Run 1/WT_1.tif" });
    tile({ stack: { id: "b", path: "/d/Run 2/WT_1.tif", label: null, role: "primary", suggestion: null }, fileName: "Run 2/WT_1.tif" });
    expect(screen.getByRole("textbox", { name: "Label for Run 1/WT_1.tif" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Label for Run 2/WT_1.tif" })).toBeInTheDocument();
  });
});

describe("a stack tile the run cannot use", () => {
  it("says a file the server could not read is unreadable", () => {
    tile({ unreadable: "the file is truncated" });
    const button = screen.getByRole("button", { name: "flat, unreadable" });
    expect(button.textContent).toContain("Unreadable");
    expect(button.getAttribute("title")).toBe("flat.tif cannot be read: the file is truncated");
  });

  it("says a file that was read but cannot be measured is not measurable, never unreadable", () => {
    tile({ unreadable: "it is a single 2D image, and this analysis measures z-stacks", unfit: true });
    const button = screen.getByRole("button", { name: "flat, cannot be measured" });
    expect(button.textContent).toContain("Not measurable");
    expect(button.textContent).not.toContain("Unreadable");
    expect(button.getAttribute("title")).toBe("flat.tif cannot be measured: it is a single 2D image, and this analysis measures z-stacks");
  });
});

describe("a stack tile's context menu", () => {
  it("opens on right-click and from the keyboard, with the tile's own actions", () => {
    const onLeaveOut = vi.fn();
    const onExtra = vi.fn();
    tile({ usesExtras: true, onLeaveOut, onExtra });
    fireEvent.contextMenu(screen.getByRole("button", { name: "flat" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Open in Explore", "Rename", "Mark as an extra field", "Leave flat out"]);
    expect(screen.getByRole("menuitem", { name: "Open in Explore" })).toHaveFocus();
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark as an extra field" }));
    expect(onExtra).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "flat" }), { key: "F10", shiftKey: true });
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave flat out" }));
    expect(onLeaveOut).toHaveBeenCalledOnce();
  });

  it("never offers to open a file that cannot be read", () => {
    tile({ unreadable: "the file is truncated" });
    fireEvent.contextMenu(screen.getByRole("button", { name: "flat, unreadable" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Rename", "Leave flat out"]);
  });
});

describe("a stack tile as one Tab stop of its condition", () => {
  it("is the one Tab takes only while it is the condition's stop; its other controls are passed by", () => {
    tile({ usesExtras: true, tabStop: false });
    expect(screen.getByRole("button", { name: "flat" })).toHaveAttribute("tabindex", "-1");
    for (const other of [screen.getByRole("button", { name: "Leave out flat" }), screen.getByRole("button", { name: "Extra field: flat" }), screen.getByRole("textbox", { name: "Label for flat.tif" })]) {
      expect(other).toHaveAttribute("tabindex", "-1");
    }
  });

  it("tells its condition it took focus", () => {
    const onFocusPick = vi.fn();
    tile({ onFocusPick });
    fireEvent.focus(screen.getByRole("button", { name: "flat" }));
    expect(onFocusPick).toHaveBeenCalledOnce();
  });

  it("leaves its stack out on Delete or Backspace, and renames it on F2 or from its menu", () => {
    const onLeaveOut = vi.fn();
    tile({ onLeaveOut });
    const pick = screen.getByRole("button", { name: "flat" });
    fireEvent.keyDown(pick, { key: "Delete" });
    fireEvent.keyDown(pick, { key: "Backspace" });
    fireEvent.keyDown(pick, { key: "Backspace", metaKey: true });
    expect(onLeaveOut).toHaveBeenCalledTimes(2);
    // the sheet's Delete leaves out the selection the tile is in (`onDelete`); its button still leaves out its stack alone
    const onDelete = vi.fn();
    tile({ onLeaveOut, onDelete, stack: { id: "t", path: "/d/B/dark.tif", label: null, role: "primary", suggestion: null }, shortName: "dark" });
    fireEvent.keyDown(screen.getByRole("button", { name: "dark" }), { key: "Delete" });
    expect([onDelete.mock.calls.length, onLeaveOut.mock.calls.length]).toEqual([1, 2]);
    fireEvent.keyDown(pick, { key: "F2" });
    const field = screen.getByRole("textbox", { name: "Label for flat.tif" });
    expect(field).toHaveFocus();
    act(() => pick.focus());
    fireEvent.contextMenu(pick);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(field).toHaveFocus();
  });
});
