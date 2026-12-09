import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { extrasLine } from "./ConditionHeader";
import { SuggestionMark } from "./SuggestionMark";

describe("a stack that may be an extra field", () => {
  it("carries the question on its tile, answered from the mark's popover", async () => {
    const onMark = vi.fn();
    const onKeep = vi.fn();
    render(<SuggestionMark name="dextran 1_2" suggestion="second field of dextran 1?" onMark={onMark} onKeep={onKeep} />);
    const mark = screen.getByRole("button", { name: "dextran 1_2: second field of dextran 1?" });
    await userEvent.click(mark);
    const panel = screen.getByRole("dialog", { name: "Is dextran 1_2 an extra field?" });
    expect(panel).toHaveTextContent("Dextran 1_2: second field of dextran 1?");
    await userEvent.click(screen.getByRole("button", { name: "Mark extra field" }));
    expect(onMark).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(mark);
    await userEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(onKeep).toHaveBeenCalledOnce();
  });

  it("is counted in one line under its condition", () => {
    expect(extrasLine(1)).toBe("One possible extra field, marked on its tile.");
    expect(extrasLine(2)).toBe("2 possible extra fields, marked on their tiles.");
  });
});
