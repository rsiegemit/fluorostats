import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { RunPanel } from "./RunPanel";
import { LabelsQuestion } from "./RunQuestions";
import type { Experiment } from "./useExperiment";
import { unblanked } from "./useRunQuestions";
import { groupedNotes, informativeNames, oddChannels, positionNote } from "./useChannelCheck";

const stack = (id: string) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion: null });
const cond = (id: string, blanks: string[], ids: string[]) => ({ id, name: id, color: 0, blanks, stacks: ids.map(stack) });
const ODD = { stackId: "d5", label: "Day 5 (1)", sentence: "Day 5 (1): no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647); taken by position, so it may be the wrong stain.", condition: "Day 5", note: "no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647); taken by position, so it may be the wrong stain", channels: ["DAPI", "Alexa Fluor 647"] };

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
    sheetKind: "viability",
    blanksUsed: false,
    counts: { conditions: 2, suggestions: 0 },
    summary: "",
    kind: "viability",
    runCount: 4,
    warning: null,
    shallow: [],
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run: vi.fn(() => Promise.resolve()),
    dispatch: vi.fn(),
    mapped: [],
    oddChannels: [],
    channelNotes: [],
    out: { leaveOut: vi.fn() },
    duplicateQuestion: { open: false, copies: [], links: [], across: [], copiesOpen: false, keep: () => {} },
    pooledQuestion: { found: [], open: false, pending: false, merge: () => {}, keepApart: () => {} },
    emptyConditions: [],
    stackProgress: { done: 0, total: 0 },
    leaveOutPaths: vi.fn(),
    ...over,
  }) as unknown as Experiment;

describe("Run's question about stacks on other channels", () => {
  it("offers leaving them out of the run first, with why, and counts them only when asked", async () => {
    const ex = experiment({ oddChannels: [ODD], channelNotes: [ODD.sentence] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).not.toHaveBeenCalled();
    // one sentence with the channels, never restated in a list under it
    expect(screen.getByText("Day 5 (1) (DAPI, Alexa Fluor 647) may be measured on the wrong channels.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Stacks with other channels" })).toBeNull();
    expect(screen.getByRole("button", { name: "Keep out" })).toHaveFocus();
    // Run again does not skip the question
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).not.toHaveBeenCalled();
    // each answer carries its question for a screen reader
    expect(screen.getByRole("button", { name: "Keep out" })).toHaveAccessibleDescription(/may be measured on the wrong channels/);
    await userEvent.click(screen.getByRole("button", { name: "Keep out" }));
    // left out of the run with why, never measured as an extra field: it has no live and dead channel to measure
    expect(ex.dispatch).toHaveBeenCalledWith({ type: "removeStacks", stackIds: ["d5"], why: { d5: "no live or dead dye in its channel names" } });
    expect(ex.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "setRoles" }));
    // answered, the run goes on: one Run, however many questions
    expect(ex.run).toHaveBeenCalledOnce();
  });

  it("says a stack the run will refuse has no live and dead channel, and that counted anyway it is skipped", async () => {
    const note = "no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647), and the channel left for dead is a nuclear stain or transmitted light, so it cannot be measured until its dead channel is chosen";
    const ex = experiment({ oddChannels: [{ ...ODD, note, sentence: `Day 5 (1): ${note}.` }] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(
      screen.getByText(
        "Day 5 (1) has no live or dead dye (DAPI, Alexa Fluor 647). If counted, the run skips it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/may be measured on the wrong channels/)).toBeNull();
  });

  it("runs counting them on Count anyway", async () => {
    const ex = experiment({ oddChannels: [ODD] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Count anyway" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });

  it("offers counting them first when keeping them out would leave nothing to count", async () => {
    const ex = experiment({ draft: { conditions: [cond("Day 5", [], ["d5"])], folder: null, control: null }, oddChannels: [ODD] });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("button", { name: "Count anyway" })).toHaveFocus();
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
    const ex = experiment({ draft, blanksUsed: true, manifestKind: "depth", sheetKind: "depth", kind: "depth" });
    render(<RunPanel ex={ex} onJump={onJump} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByText(/“12 h” has no blank, while the other conditions have one/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a blank for 12 h" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Choose a blank for 12 h" }));
    expect(onJump).toHaveBeenCalledWith("12 h");
    expect(ex.run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });
});

describe("stacks whose channel names show no live or dead dye", () => {
  const note = "no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647); taken by position, so it may be the wrong stain";
  const ch = (...names: string[]) => names.map((name) => ({ name }));
  const draft = { conditions: [{ ...cond("Day 5", [], ["d5", "c", "e"]), stacks: [stack("d5"), stack("c"), stack("e"), { ...stack("x"), role: "aux" }] }], folder: null, control: null };

  it("are the counted stacks the server notes whose names differ from most stacks', unless both channels are set", () => {
    const meta = new Map([
      ["/d/d5.tif", { live_dead_note: note, channels: ch("DAPI", "Alexa Fluor 647") }],
      ["/d/c.tif", { live_dead_note: "", channels: ch("Alexa Fluor 488", "PI") }],
      ["/d/e.tif", { live_dead_note: "", channels: ch("Alexa Fluor 488", "PI") }],
      ["/d/x.tif", { live_dead_note: note, channels: ch("DAPI", "Alexa Fluor 647") }],
    ]);
    expect(oddChannels(draft as never, meta)).toEqual([{ stackId: "d5", label: "d5", sentence: `d5: ${note}.`, condition: "Day 5", note, channels: ["DAPI", "Alexa Fluor 647"] }]);
    expect(oddChannels(draft as never, meta, true)).toEqual([]);
    expect(positionNote(draft as never, meta, oddChannels(draft as never, meta))).toBeNull();
  });

  it("are none when the names say nothing (Ch1, Ch2) or every stack is named alike: one note says the channels go by position", () => {
    for (const names of [ch("Ch1-T1", "Ch2-T2"), ch("C1", "C2"), ch("Channel 0", "Channel 1"), ch("DAPI", "Alexa Fluor 647")]) {
      const meta = new Map(["d5", "c", "e", "x"].map((id) => [`/d/${id}.tif`, { live_dead_note: "no channel name shows a live or dead dye", channels: names }]));
      const odd = oddChannels(draft as never, meta);
      expect(odd).toEqual([]);
      expect(positionNote(draft as never, meta, odd)).toBe(
        `The channel names (${names.map((n) => n.name).join(", ")}) do not show a live and a dead dye, so the run takes those channels by position: set the live and dead channels if that may be wrong.`,
      );
      expect(positionNote(draft as never, meta, odd, true)).toBeNull();
    }
  });

  it("tells names that say what a channel holds from generic ones", () => {
    expect(informativeNames(["Ch1", "Ch2"])).toBe(false);
    expect(informativeNames(["", "CH 2-T1"])).toBe(false);
    expect(informativeNames(["488 nm", "Ch2"])).toBe(true);
    expect(informativeNames(["Green", "Red"])).toBe(true);
  });

  it("say one line per distinct note, the stacks named by condition, three at most and the rest counted", () => {
    const note = "no channel name shows a dead dye (channels: Alexa Fluor 488); taken by position, so it may be the wrong stain";
    const odd = (condition: string, label: string, n = note) => ({ stackId: `${condition}/${label}`, label, sentence: `${label}: ${n}.`, condition, note: n, channels: [] });
    const many = [odd("Gelatin", "dextran 1"), odd("Alginate 1%", "dextran 1"), odd("Alginate 1%", "dextran 2"), odd("Alginate 2%", "dextran 1"), odd("Day 5", "Day 5 (1)", "other")];
    expect(groupedNotes(many)).toEqual([`4 stacks (Gelatin › dextran 1, Alginate 1% › dextran 1, Alginate 1% › dextran 2 and 1 more): ${note}.`, "Day 5 (1): other."]);
    expect(groupedNotes(many.slice(0, 2))).toEqual([`2 stacks (Gelatin › dextran 1, Alginate 1% › dextran 1): ${note}.`]);
  });
});

describe("Run's question about label images", () => {
  it("lists them by condition when they are in several", () => {
    const conditionOf = new Map([
      ["/d/A/a_mask.tif", "Gel A"],
      ["/d/A/b_mask.tif", "Gel A"],
      ["/d/B/c_mask.tif", "Gel B 1 %"],
    ]);
    render(<LabelsQuestion files={[...conditionOf.keys()]} conditionOf={conditionOf} onLeaveOut={() => {}} onMeasure={() => {}} />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Gel A: a_mask.tif and b_mask.tif", "Gel B 1 %: c_mask.tif"]);
  });
});

describe("the analysis while the stacks are read", () => {
  it("is named nowhere, heading or menu, until the one the stacks open on is known", () => {
    const LIVE_DEAD = { id: "viability", title: "Live/Dead", summary: "", params: [] };
    const ex = (loading: string | null) => experiment({ analyses: [LIVE_DEAD], analysisId: null, loading });
    const { rerender } = render(<RunPanel ex={ex("Reading Gel…")} onJump={() => {}} />);
    expect(screen.getByRole("heading", { level: 2, name: "Analysis" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analysis, Change" })).toBeInTheDocument();
    rerender(<RunPanel ex={ex(null)} onJump={() => {}} />);
    expect(screen.getByRole("heading", { level: 2, name: "Live/Dead" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analysis: Live/Dead, Change" })).toBeInTheDocument();
  });
});
