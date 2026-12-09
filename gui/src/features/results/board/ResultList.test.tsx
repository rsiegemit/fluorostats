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

  it("lists the tested measures strongest first, each with its largest effect in words, so the one that differs most is on top", () => {
    const t = (metricCol: string, q: number, delta: number) => ({ metric: metricCol, window: "", a: "A", b: "B", nA: 3, nB: 3, p: q, q, delta, test: "", correction: "", reason: "" });
    const DENSITY = metric("density_per_mm3", "Structures per mm³");
    const tests = { volume_fraction: [t("volume_fraction", 0.3, 0.4)], density_per_mm3: [t("density_per_mm3", 0.094, -1)] } as Record<string, ReturnType<typeof t>[]>;
    render(<ResultList board={board({ shown: [SHARE, COUNT, DENSITY], all: [SHARE, COUNT, DENSITY], testsOf: (c: string) => tests[c] ?? [] })} onShow={vi.fn()} />);
    const names = screen.getAllByRole("button").filter((b) => b.hasAttribute("data-go")).map((b) => b.textContent);
    expect(names).toEqual(["Structures per mm³No clear difference · samples don't overlap", "Share of gel volumeNo clear difference · largest effect medium", "Structures foundNot tested"]);
    expect(screen.getByText("Strongest first")).toBeInTheDocument();
  });

  it("marks one tool in progress at a time: the figure sheet, while it is up, not the comparison under it", () => {
    render(<ResultList board={board({ open: { column: SHARE.column, tool: "compare" }, figure: COUNT.column })} onShow={vi.fn()} />);
    expect(screen.getAllByRole("button", { current: true })).toHaveLength(1);
    expect(within(row("Structures found")).getByText("Making a figure")).toBeInTheDocument();
    expect(screen.queryByText("Comparing conditions")).toBeNull();
    expect(within(row("Share of gel volume")).getByText("Not tested")).toBeInTheDocument();
  });
});
