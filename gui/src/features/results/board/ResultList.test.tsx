import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MetricSpec } from "../summaryModel";
import { ResultList } from "./ResultList";
import type { Board } from "./useBoard";

const metric = (column: string, label: string): MetricSpec => ({ column, label, unit: "", format: "number", help: "" }) as MetricSpec;
const SHARE = metric("volume_fraction", "Share of gel volume");
const COUNT = metric("n_domains", "Structures found");

function board(over: Partial<Board>): Board {
  return { shown: [SHARE, COUNT], all: [SHARE, COUNT], open: null, figure: null, groupsOf: () => [], testsOf: () => [], toggle: vi.fn(), resetMeasures: vi.fn(), ...over } as unknown as Board;
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

describe("the results index", () => {
  it("marks the measure whose tool is open", () => {
    render(<ResultList board={board({ open: { column: SHARE.column, tool: "compare" } })} onShow={vi.fn()} />);
    expect(row("Share of gel volume")).toHaveAttribute("aria-current", "true");
    expect(within(row("Share of gel volume")).getByText("Comparing conditions")).toBeInTheDocument();
    expect(row("Structures found")).not.toHaveAttribute("aria-current");
  });

  it("offers to add only the measures not on the board, matched by column", () => {
    const depth = metric("usable_depth_um", "Usable depth");
    // the board's usual measures come as their own objects, equal in column to those in `all`
    render(<ResultList board={board({ shown: [{ ...SHARE }, { ...COUNT }], all: [SHARE, COUNT, depth] })} onShow={vi.fn()} />);
    expect(screen.getByRole("button", { name: "1 more measure" })).toBeInTheDocument();
  });

  it("marks one tool in progress at a time: the figure sheet, while it is up, not the comparison under it", () => {
    render(<ResultList board={board({ open: { column: SHARE.column, tool: "compare" }, figure: COUNT.column })} onShow={vi.fn()} />);
    expect(screen.getAllByRole("button", { current: true })).toHaveLength(1);
    expect(within(row("Structures found")).getByText("Making a figure")).toBeInTheDocument();
    expect(screen.queryByText("Comparing conditions")).toBeNull();
    expect(within(row("Share of gel volume")).getByText("Not tested")).toBeInTheDocument();
  });
});
