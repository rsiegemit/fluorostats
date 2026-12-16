import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "./Button";
import { Segmented } from "./Form";
import { hintDelayMs, TIP_LEAVE_MS, Tooltip } from "./Tooltip";

afterEach(() => vi.useRealTimers());

describe("a tooltip (WCAG 1.4.13)", () => {
  it("stays while the pointer moves from its trigger onto it, and goes once the pointer has left both", () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Runs so far">
        <button type="button">Runs</button>
      </Tooltip>,
    );
    const anchor = screen.getByRole("button", { name: "Runs" }).parentElement!;
    fireEvent.pointerEnter(anchor);
    act(() => vi.advanceTimersByTime(hintDelayMs()));
    const tip = screen.getByRole("tooltip");
    fireEvent.pointerLeave(anchor);
    fireEvent.pointerEnter(tip);
    act(() => vi.advanceTimersByTime(TIP_LEAVE_MS * 4));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Runs so far");
    fireEvent.pointerLeave(tip);
    act(() => vi.advanceTimersByTime(TIP_LEAVE_MS));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("stays put until the pointer leaves, and Escape dismisses it without moving the pointer", () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Runs so far">
        <button type="button">Runs</button>
      </Tooltip>,
    );
    const anchor = screen.getByRole("button", { name: "Runs" }).parentElement!;
    fireEvent.pointerEnter(anchor);
    act(() => vi.advanceTimersByTime(hintDelayMs() + 60_000));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("goes when focus moves elsewhere while the pointer rests on its trigger (the palette opened by its shortcut)", () => {
    vi.useFakeTimers();
    render(
      <>
        <Tooltip content="Find a stack or command">
          <button type="button">Search</button>
        </Tooltip>
        <input aria-label="Find" />
      </>,
    );
    const anchor = screen.getByRole("button", { name: "Search" }).parentElement!;
    fireEvent.pointerEnter(anchor);
    act(() => vi.advanceTimersByTime(hintDelayMs()));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    act(() => screen.getByRole("textbox", { name: "Find" }).focus());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("goes on Escape even when a popover closing on that Escape stops it from going further", () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Runs so far">
        <button type="button">Runs</button>
      </Tooltip>,
    );
    const stop = (e: KeyboardEvent) => e.key === "Escape" && e.stopPropagation();
    document.addEventListener("keydown", stop);
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Runs" }).parentElement!);
    act(() => vi.advanceTimersByTime(hintDelayMs()));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    document.removeEventListener("keydown", stop);
  });

  it("is the trigger's description, read by screen readers without hovering: its words and its shortcut", () => {
    render(
      <Segmented
        label="View mode"
        value="slice"
        onChange={() => {}}
        options={[
          { value: "slice", label: "Slice", title: "One slice at a time", shortcut: "fit" },
          { value: "side", label: "Side views" },
        ]}
      />,
    );
    expect(screen.getByRole("radio", { name: "Slice" })).toHaveAccessibleDescription("One slice at a time, shortcut F");
    expect(screen.getByRole("radio", { name: "Side views" })).not.toHaveAttribute("aria-describedby");
  });

  it("never repeats the trigger's name as its description: an icon button is described by its shortcut alone", () => {
    render(
      <>
        <IconButton label="Fit to window" shortcut="fit" icon={<svg />} />
        <IconButton label="Close" icon={<svg />} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Fit to window" })).toHaveAccessibleDescription("Shortcut F");
    expect(screen.getByRole("button", { name: "Close" })).not.toHaveAttribute("aria-describedby");
  });

  it("keeps a description the trigger already had", () => {
    render(
      <>
        <p id="why">Nothing to run yet.</p>
        <Tooltip content="Run every condition">
          <button type="button" aria-describedby="why">
            Run
          </button>
        </Tooltip>
      </>,
    );
    expect(screen.getByRole("button", { name: "Run" })).toHaveAccessibleDescription("Nothing to run yet. Run every condition");
  });
});
