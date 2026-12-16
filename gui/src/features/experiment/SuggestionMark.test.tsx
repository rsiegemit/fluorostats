import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { extrasLine, noneUsable } from "./ConditionHeader";
import { SuggestionMark } from "./SuggestionMark";

describe("a stack that may be an extra field", () => {
  it("carries the question on its tile, answered from the mark's popover", async () => {
    const onMark = vi.fn();
    const onKeep = vi.fn();
    const onLeaveOut = vi.fn();
    render(<SuggestionMark name="dextran 1_2" suggestion="second field of dextran 1?" onMark={onMark} onKeep={onKeep} onLeaveOut={onLeaveOut} />);
    const mark = screen.getByRole("button", { name: "dextran 1_2: second field of dextran 1?" });
    await userEvent.click(mark);
    const panel = screen.getByRole("dialog", { name: "Is dextran 1_2 an extra field?" });
    expect(panel).toHaveTextContent("dextran 1_2: second field of dextran 1?");
    // what an extra field does to the statistics, said where the choice is made
    expect(panel).toHaveTextContent(/left out of the means and tests/);
    await userEvent.click(screen.getByRole("button", { name: "Mark extra field" }));
    expect(onMark).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(mark);
    await userEvent.click(screen.getByRole("button", { name: "Keep as a sample" }));
    expect(onKeep).toHaveBeenCalledOnce();
    await userEvent.click(mark);
    await userEvent.click(screen.getByRole("button", { name: "Leave out" }));
    expect(onLeaveOut).toHaveBeenCalledOnce();
  });

  it("is counted in one line under its condition", () => {
    expect(extrasLine(1)).toBe("One possible extra field");
    expect(extrasLine(2)).toBe("2 possible extra fields");
  });
});

describe("a condition with no stack to use (r15 ood N8)", () => {
  const stacks = [{ path: "/d/a.tif" }, { path: "/d/b.tif" }];
  it("says the files read but cannot be measured, when that is why", () => {
    expect(noneUsable(stacks, new Set(["/d/a.tif", "/d/b.tif"]))).toBe("No stack that can be measured");
    expect(noneUsable(stacks, new Set(["/d/a.tif", "/d/b.tif"]), "image")).toBe("No image that can be measured");
    expect(noneUsable(stacks, new Set(["/d/a.tif"]))).toBe("No stack that can be read or measured");
    expect(noneUsable(stacks)).toBe("No stack that can be read");
  });
});
