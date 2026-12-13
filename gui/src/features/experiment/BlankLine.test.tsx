import { useReducer } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BlankLine } from "./BlankLine";
import { type Action, experimentBlanks, reducer } from "./model";
import type { Draft } from "./draft";

// a flat time course filled with every blank pooled onto every time point (the paper's case)
const blanks = ["/d/4h/blank.tif", "/d/12 h/blank.tif", "/d/24h/no dye.tif"];
const start: Draft = {
  folder: "/d",
  control: null,
  conditions: ["4h", "12 h", "24h"].map((name, i) => ({ id: `c${i}`, name, color: i, blanks: [...blanks], stacks: [] })),
};

function Sheet() {
  const [draft, dispatch] = useReducer((d: Draft, a: Action) => reducer(d, a), start);
  return (
    <>
      {draft.conditions.map((c) => (
        <BlankLine key={c.id} condition={c} pool={experimentBlanks(draft)} dispatch={dispatch} over={false} drop={{}} onChoose={() => {}} />
      ))}
    </>
  );
}

describe("each condition's blank chooser", () => {
  it("ticks the blanks a condition subtracts, by keyboard, and gives that choice to every condition", async () => {
    render(<Sheet />);
    await userEvent.click(screen.getByRole("button", { name: "Blank of 4h: 3 blanks" }));
    const chooser = screen.getByRole("dialog", { name: "Blank of 4h" });
    const group = within(chooser).getByRole("group", { name: "Subtracted from 4h" });
    // alike names carry their folder
    const boxes = within(group).getAllByRole("checkbox");
    expect(boxes.map((b) => b.closest("label")!.textContent)).toEqual(["4h/blank.tif", "12 h/blank.tif", "24h/no dye.tif"]);
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    // untick the two other time points' blanks with the keyboard; they stay to tick again
    // the chooser takes focus on its first box: Tab reaches each box in turn
    await waitFor(() => expect(boxes[0]).toHaveFocus());
    await userEvent.tab();
    await userEvent.keyboard(" ");
    await userEvent.tab();
    await userEvent.keyboard(" ");
    expect(screen.getByRole("button", { name: "Blank of 4h: blank.tif" })).toBeInTheDocument();
    expect(within(group).getAllByRole("checkbox")).toHaveLength(3);
    // the others keep theirs until this one is given to them all
    expect(screen.getByRole("button", { name: "Blank of 12 h: 3 blanks" })).toBeInTheDocument();
    await userEvent.click(within(chooser).getByRole("button", { name: "Use this blank for every condition" }));
    for (const name of ["4h", "12 h", "24h"]) expect(screen.getByRole("button", { name: `Blank of ${name}: blank.tif` })).toBeInTheDocument();
  });

  it("offers every blank of the experiment, ticking one in adds it", async () => {
    render(<Sheet />);
    await userEvent.click(screen.getByRole("button", { name: "Blank of 24h: 3 blanks" }));
    const box = screen.getByRole("checkbox", { name: "24h/no dye.tif" });
    await userEvent.click(box);
    await userEvent.click(box);
    expect(box).toBeChecked();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
