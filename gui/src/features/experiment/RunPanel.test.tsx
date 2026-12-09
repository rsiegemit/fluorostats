import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { RunPanel } from "./RunPanel";
import type { Experiment } from "./useExperiment";

// only what the panel reads: a domains run with one stack suggested as an extra field
const experiment = (run: () => Promise<void>) =>
  ({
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

    await userEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(run).toHaveBeenCalledOnce();
  });
});
