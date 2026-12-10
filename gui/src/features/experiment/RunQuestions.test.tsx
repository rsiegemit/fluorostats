import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { RunPanel } from "./RunPanel";
import type { Experiment } from "./useExperiment";
import { unblanked } from "./useRunQuestions";

const stack = (id: string) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion: null });
const cond = (id: string, blanks: string[], ids: string[]) => ({ id, name: id, color: 0, blanks, stacks: ids.map(stack) });
const ODD = { stackId: "d5", label: "Day 5 (1)", sentence: "Day 5 (1) has DAPI and Alexa Fluor 647, not Alexa Fluor 488 and PI like the other stacks: its live and dead channels would be wrong." };

// only what the panel reads
const experiment = (over: Partial<Record<string, unknown>>) =>
  ({
    draft: { conditions: [cond("Day 1", [], ["a", "b"]), cond("Day 5", [], ["d5", "c"])], folder: null, control: null },
    analysis: { id: "viability", title: "Live/Dead", summary: "" },
    analyses: [],
    params: [],
    title: "Run",
    setTitleEdit: () => {},
    outputBase: null,
    setOutputBase: () => {},
    outputPreview: null,
    startFolder: "/",
    checklist: [],
    blocked: null,
    checking: false,
    manifestKind: "viability",
    blanksUsed: false,
    counts: { conditions: 2, suggestions: 0 },
    summary: "",
    kind: "viability",
    runCount: 4,
    warning: null,
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run: vi.fn(() => Promise.resolve()),
    dispatch: () => {},
    mapped: [],
    oddChannels: [],
    channelNotes: [],
    out: { leaveOut: vi.fn() },
    ...over,
  }) as unknown as Experiment;

describe("Run's question about stacks on other channels", () => {
  it("offers leaving them out first, and runs with them only when asked", async () => {
    const ex = experiment({ oddChannels: [ODD], channelNotes: [ODD.sentence] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).not.toHaveBeenCalled();
    expect(screen.getByText("Day 5 (1) would be measured on the wrong channels.")).toBeInTheDocument();
    // said once, in the question
    expect(screen.getAllByText(ODD.sentence)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Leave it out" })).toHaveFocus();
    // Run again does not skip the question
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    expect(ex.out.leaveOut).toHaveBeenCalledWith(["d5"]);
    expect(ex.run).not.toHaveBeenCalled();
  });

  it("runs with them on Run with it", async () => {
    const ex = experiment({ oddChannels: [ODD] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Run with it" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });
});

describe("Run's question about a condition without a blank", () => {
  const draft = { conditions: [cond("4 h", ["/d/blank.tif"], ["a"]), cond("12 h", [], ["b"])], folder: null, control: null };

  it("finds the conditions left unsubtracted beside subtracted ones", () => {
    expect(unblanked(draft as never, true)).toEqual([{ id: "12 h", name: "12 h" }]);
    expect(unblanked(draft as never, false)).toEqual([]);
    expect(unblanked({ ...draft, conditions: [cond("a", [], ["a"]), cond("b", [], ["b"])] } as never, true)).toEqual([]);
  });

  it("shows the condition first, and runs anyway on request", async () => {
    const onJump = vi.fn();
    const ex = experiment({ draft, blanksUsed: true, manifestKind: "depth", kind: "depth" });
    render(<RunPanel ex={ex} onJump={onJump} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByText(/12 h has no blank, while the other conditions have one/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a blank for 12 h" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Choose a blank for 12 h" }));
    expect(onJump).toHaveBeenCalledWith("12 h");
    expect(ex.run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });
});
