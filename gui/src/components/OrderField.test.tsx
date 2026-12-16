import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrderField, moveItem, parseOrder } from "./OrderField";

describe("an order of groups", () => {
  it("reads commas and moves one item", () => {
    expect(parseOrder(" d1, d3 ,,d7 ")).toEqual(["d1", "d3", "d7"]);
    expect(parseOrder(null)).toEqual([]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 5)).toEqual(["a", "b", "c"]);
  });

  it("moves a row with its arrows, leaves a group out and puts it back", () => {
    const onChange = vi.fn();
    const { rerender } = render(<OrderField label="Groups, in order" value="d1, d3, d7" groups={["d1", "d3", "d7"]} onChange={onChange} />);
    const set = screen.getByRole("group", { name: "Groups, in order" });
    expect(within(set).getByRole("button", { name: "Move d1 earlier" })).toBeDisabled();
    fireEvent.click(within(set).getByRole("button", { name: "Move d7 earlier" }));
    expect(onChange).toHaveBeenLastCalledWith("d1, d7, d3");
    fireEvent.click(within(set).getByRole("checkbox", { name: "d3" }));
    expect(onChange).toHaveBeenLastCalledWith("d1, d7");

    rerender(<OrderField label="Groups, in order" value="d1, d7" groups={["d1", "d3", "d7"]} onChange={onChange} />);
    fireEvent.click(within(set).getByRole("checkbox", { name: "d3" }));
    expect(onChange).toHaveBeenLastCalledWith("d1, d7, d3");
  });

  it("takes focus on its first group when asked to", () => {
    render(<OrderField label="Groups, in order" value="a, b" groups={["a", "b"]} onChange={vi.fn()} autoFocus />);
    expect(screen.getByRole("checkbox", { name: "a" })).toHaveFocus();
  });

  it("moves a row dragged onto another", () => {
    const onChange = vi.fn();
    render(<OrderField label="Groups, in order" value="a, b, c" groups={["a", "b", "c"]} onChange={onChange} />);
    const rows = screen.getAllByRole("listitem");
    fireEvent.dragStart(rows[2]!);
    fireEvent.drop(rows[0]!);
    expect(onChange).toHaveBeenLastCalledWith("c, a, b");
  });
});
