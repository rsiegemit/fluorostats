import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { RunPanel } from "./RunPanel";
import type { Experiment } from "./useExperiment";

const stack = (id: string, suggestion: string | null = null) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion });
const OK_DRAFT = { conditions: [{ id: "c1", name: "Gel", color: 0, blanks: [], stacks: [stack("a"), stack("b"), stack("c"), stack("a_2", "second field of a?")] }], folder: null, control: null };

// only what the panel reads: a domains run with one stack suggested as an extra field
const experiment = (run: () => Promise<void>, draft: unknown = OK_DRAFT) =>
  ({
    draft,
    analysis: { id: "domains", title: "Structures", summary: "" },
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
    manifestKind: "domains",
    counts: { conditions: 2, suggestions: 1 },
    summary: "",
    kind: "domains",
    runCount: 6,
    warning: null,
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run,
    dispatch: () => {},
  }) as unknown as Experiment;

describe("RunPanel", () => {
  it("asks about possible extra fields before running, says the run waits on it, and moves focus to the answers", async () => {
    const run = vi.fn(() => Promise.resolve());
    render(<RunPanel ex={experiment(run)} onJump={() => {}} />);
    expect(screen.getByText("Ready to run.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByText("Ready to run.")).not.toBeInTheDocument();
    expect(screen.getByText("One question before the run:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark it as an extra field" })).toHaveFocus();
    // the samples each condition keeps are always said
    expect(screen.getByText(/Marking it would leave Gel with 3 samples\./)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(run).toHaveBeenCalledOnce();
  });

  it("says when marking would leave a condition thin and puts Run anyway first", async () => {
    const run = vi.fn(() => Promise.resolve());
    const thin = { conditions: [{ id: "c1", name: "4 h", color: 0, blanks: [], stacks: [stack("a"), stack("a_2", "second field of a?")] }], folder: null, control: null };
    render(<RunPanel ex={experiment(run, thin)} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByText(/would leave 4 h with 1 sample/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run anyway" })).toHaveFocus();
  });

  it("flags a stack whose channels are not the others' before the run", () => {
    const ex = { ...experiment(vi.fn(() => Promise.resolve())), channelNotes: ["Day 5 (1) has DAPI and Alexa Fluor 647, not Alexa Fluor 488 and PI like the other stacks: its live and dead channels would be wrong."] } as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText(/Day 5 \(1\) has DAPI and Alexa Fluor 647/)).toBeInTheDocument();
  });
});
