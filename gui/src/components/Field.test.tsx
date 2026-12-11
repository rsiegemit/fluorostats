import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Param } from "@/api/types";
import { Field } from "./Field";
import { Select } from "./Form";
import { hintDelayMs, TIP_LEAVE_MS } from "./Tooltip";
import { IconButton } from "./Button";
import { moreText } from "./SettingsForm";
import { Slider } from "./Slider";

const HELP = "Only structures brighter than their surroundings by this factor are counted.";

function Row() {
  return (
    <Field label="Background from" help={HELP} htmlFor="bg">
      <Select id="bg" defaultValue="a">
        <option value="a">control 1.5.oib</option>
      </Select>
    </Field>
  );
}

afterEach(() => vi.useRealTimers());

describe("a setting's help", () => {
  it("is not a line under the control, but the control's accessible description", () => {
    render(<Row />);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Background from" })).toHaveAccessibleDescription(HELP);
  });

  it("shows as a tooltip when the control takes keyboard focus, and Escape hides it", async () => {
    const user = userEvent.setup();
    render(<Row />);
    await user.tab();
    expect(screen.getByRole("combobox", { name: "Background from" })).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent(HELP);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows after a rest when the pointer is on the label, and goes once it has left", () => {
    vi.useFakeTimers();
    render(<Row />);
    const label = screen.getByText("Background from");
    fireEvent.pointerEnter(label.parentElement!);
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(hintDelayMs()));
    expect(screen.getByRole("tooltip")).toHaveTextContent(HELP);
    fireEvent.pointerLeave(label.parentElement!);
    act(() => vi.advanceTimersByTime(TIP_LEAVE_MS));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("describes a slider's track and its value box, and adds what the ends mean", () => {
    render(<Slider label="Brighter than surroundings by" heading="Brighter than surroundings by" help={HELP} ends={["fainter", "brighter"]} value={1.5} min={1} max={3} step={0.1} onChange={() => {}} />);
    const description = `${HELP} Lower is fainter; higher is brighter.`;
    expect(screen.getByRole("slider", { name: "Brighter than surroundings by" })).toHaveAccessibleDescription(description);
    expect(screen.getByRole("textbox", { name: "Brighter than surroundings by value" })).toHaveAccessibleDescription(description);
  });

  it("takes the focus once its track is clicked, so the arrow keys move it next (WebKit does not focus it itself)", () => {
    render(<Slider label="Brighter than surroundings by" value={1.5} min={1} max={3} step={0.1} onChange={() => {}} />);
    const track = screen.getByRole("slider", { name: "Brighter than surroundings by" });
    fireEvent.pointerUp(track);
    expect(track).toHaveFocus();
  });
});

describe("an icon button", () => {
  it("is named by its label and shows it with its shortcut's keys on keyboard focus", async () => {
    const user = userEvent.setup();
    render(<IconButton label="Fit to window" shortcut="fit" icon={<svg />} />);
    const button = screen.getByRole("button", { name: "Fit to window" });
    expect(button).toHaveAttribute("aria-keyshortcuts", "F");
    await user.tab();
    expect(screen.getByRole("tooltip")).toHaveTextContent("Fit to windowF");
  });
});

describe("focus handed back", () => {
  it("shows no tooltip when focus returns after Escape (a sheet closing), only when the keyboard moves it", async () => {
    const user = userEvent.setup();
    render(<IconButton label="Fit to window" shortcut="fit" icon={<svg />} />);
    await user.keyboard("{Escape}");
    act(() => screen.getByRole("button", { name: "Fit to window" }).focus());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

describe("the folded settings' line", () => {
  const p = (name: string, def: unknown, label = name.toUpperCase()) => ({ name, default: def, label }) as Param;
  it("says how many there are and names those changed", () => {
    expect(moreText([p("a", 1), p("b", 2)], { a: 1, b: 2 })).toBe("2 more settings, all at their defaults");
    expect(moreText([p("a", 1, "Stacks at once"), p("b", 2)], { a: 3, b: 2 })).toBe("2 more settings, 1 changed: Stacks at once");
    expect(moreText([p("a", 1), p("b", 2), p("c", 3)], { a: 0, b: 0, c: 0 })).toBe("3 more settings, 3 changed: A, B and 1 more");
    expect(moreText([p("a", [1, 2])], { a: [1, 2] })).toBe("1 more setting, at its default");
  });
  it("counts a value the app filled in (from the stack's channels, or from Explore) as set, not changed", () => {
    const given = { values: { a: "GFP" }, from: "Explore" };
    expect(moreText([p("a", null, "Dye name on figures"), p("b", 2)], { a: "GFP", b: 2 }, given)).toBe("2 more settings, 1 set from Explore");
    expect(moreText([p("a", null), p("b", 2)], { a: "RFP", b: 2 }, given)).toBe("2 more settings, 1 changed: A");
    expect(moreText([p("a", null), p("b", 2)], { a: "GFP", b: 5 }, given)).toBe("2 more settings, 1 changed: B, 1 set from Explore");
  });
});
