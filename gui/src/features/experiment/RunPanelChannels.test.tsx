import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { RunPanel } from "./RunPanel";
import type { Experiment } from "./useExperiment";

// only what the panel reads: a Live/Dead run whose stacks include one on other channels
const DRAFT = { conditions: [{ id: "c1", name: "Gel", color: 0, blanks: [], stacks: [{ id: "a", path: "/d/a.tif", label: null, role: "primary", suggestion: null }] }], folder: null, control: null };
const experiment = () =>
  ({
    draft: DRAFT,
    analysis: { id: "viability", title: "Live/Dead viability", summary: "" },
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
    labelFiles: [],
    sheetKind: "viability",
    counts: { conditions: 2, suggestions: 0 },
    summary: "",
    kind: "viability",
    runCount: 6,
    warning: null,
    shallow: [],
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run: vi.fn(() => Promise.resolve()),
    dispatch: () => {},
    mapped: [],
    out: { leaveOut: () => {} },
    leaveOutUnreadable: () => {},
    duplicateQuestion: { open: false, copies: [], links: [], across: [], copiesOpen: false, keep: () => {} },
    pooledQuestion: { found: [], open: false, pending: false, merge: () => {}, keepApart: () => {} },
    emptyConditions: [],
    stackProgress: { done: 0, total: 0 },
    leaveOutPaths: () => {},
  }) as unknown as Experiment;

describe("RunPanel: stacks on other channels, before Run is pressed", () => {
  const NOTE = "GelMA 5 days (1): no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647), and the channel left for dead is a nuclear stain or transmitted light, so it cannot be measured until its dead channel is chosen.";
  const odd = [{ stackId: "a", label: "GelMA 5 days (1)", sentence: NOTE, condition: "GelMA 5 days", note: "cannot be measured", channels: ["DAPI", "Alexa Fluor 647"] }];
  const base = { ...experiment(), channelNotes: [NOTE], oddChannels: odd } as unknown as Experiment;

  it("says it in one plain line naming the stack; the technical sentence and its remedy wait in a fold", async () => {
    render(<RunPanel ex={base} onJump={() => {}} />);
    expect(screen.getByText("Ready to run. 1 question comes first: GelMA 5 days (1) has no live or dead dye.")).toBeInTheDocument();
    const fold = screen.getByText("1 note on the stacks").closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold).getByText(NOTE)).toBeInTheDocument();
    expect(within(fold).getByRole("button", { name: "Leave GelMA 5 days (1) out" })).toBeInTheDocument();
  });

  it("keeps the sentence in view for a folder run, which asks no such question", () => {
    render(<RunPanel ex={{ ...base, manifestKind: null } as unknown as Experiment} onJump={() => {}} />);
    expect(screen.getByText(NOTE).closest("details")).toBeNull();
  });
});
