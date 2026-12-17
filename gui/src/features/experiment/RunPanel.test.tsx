import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { runCommand } from "@/lib/host/appMenu";
import { blankQuestion } from "./blankQuestion";
import { emptyDraft } from "./model";
import { DATA_ASK_STATUS, RunPanel } from "./RunPanel";
import type { Experiment } from "./useExperiment";

const stack = (id: string, suggestion: string | null = null) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion });
const OK_DRAFT = { conditions: [{ id: "c1", name: "Gel", color: 0, blanks: [], stacks: [stack("a"), stack("b"), stack("c"), stack("a_2", "second field of a?")] }], folder: null, control: null };

// only what the panel reads: a domains run with one stack suggested as an extra field
const WINDOWS = { name: "auc_windows_um", label: "Depth windows", help: "", kind: "text", default: [[0, 200], "full"], advanced: true };
const WINDOWS_UM = { ...WINDOWS, help: "Ranges below the surface in µm.", kind: "windows", advanced: undefined };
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
    labelFiles: [],
    sheetKind: "domains",
    counts: { conditions: 2, suggestions: 1 },
    summary: "",
    kind: "domains",
    runCount: 6,
    warning: null,
    shallow: [],
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run,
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

describe("RunPanel settings carried from Explore", () => {
  it("says a value Explore set is set from Explore, not changed, and offers no Reset for it", () => {
    const DYE = { name: "dye", label: "Dye name on figures", help: "", kind: "text", default: null, advanced: true };
    const ex = { ...experiment(vi.fn()), params: [DYE], settings: { dye: "Dye X" }, given: { values: { dye: "Dye X" }, from: "Explore" }, tuneLine: "a.tif", tuneHolds: true, setSetting: () => {}, resetSettings: () => {} } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    // a lone setting has no header (a group of fewer than three is shown flat): its row says where its value came from
    expect(screen.getByText("Set from Explore")).toBeInTheDocument();
    expect(screen.queryByText(/changed/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
  });

  it("says windows fitted to the stacks and a dye named from its channel are set from them, never changed", () => {
    const LABEL = { name: "signal_label", label: "Dye name on figures", help: "", kind: "text", default: "Signal", advanced: true };
    const settings = { signal_label: "Alexa Fluor 488", auc_windows_um: [[0, 100], "full"] };
    const given = { values: settings, from: "Explore", fromEach: { signal_label: "the channel's name", auc_windows_um: "the stacks' depth" } };
    const ex = { ...experiment(vi.fn()), params: [LABEL, WINDOWS], settings, given, setSetting: () => {}, resetSettings: () => {} } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("Set from the channel's name")).toBeInTheDocument();
    expect(screen.getByText("Set from the stacks' depth")).toBeInTheDocument();
    expect(screen.queryByText(/changed/)).toBeNull();
  });

  it("offers the time-lapse setting only where a stack has time points (r14 walk-6 L11)", () => {
    const TIME = { name: "time_points", label: "Time-lapse files", help: "", kind: "choice", choices: ["first", "max", "each"], default: "first", advanced: true };
    const ex = (timeLapse: boolean) => ({ ...experiment(vi.fn()), params: [TIME], settings: {}, timeLapse, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={ex(false)} onJump={() => {}} />);
    expect(screen.queryByRole("combobox", { name: "Time-lapse files" })).toBeNull();
    rerender(<RunPanel ex={ex(true)} onJump={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Time-lapse files" })).toBeInTheDocument();
  });

  it("offers no 2D shortcuts to compare when every file is a single plane (r15 ood L10)", () => {
    const CUTS = { name: "shortcuts_2d", label: "Compare 2D shortcuts with 3D", help: "", kind: "boolean", default: false, advanced: true };
    const ex = (unavailable: Record<string, string>) => ({ ...experiment(vi.fn()), params: [CUTS], settings: {}, unavailable, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={ex({ shortcuts_2d: "Needs z-stacks: every image here is a single plane." })} onJump={() => {}} />);
    expect(screen.queryByRole("switch", { name: "Compare 2D shortcuts with 3D" })).toBeNull();
    rerender(<RunPanel ex={ex({})} onJump={() => {}} />);
    expect(screen.getByRole("switch", { name: "Compare 2D shortcuts with 3D" })).toBeInTheDocument();
  });

  it("says before any stack is added that the depth ranges are fitted to the stacks then (r12 desktop N8)", () => {
    const depth = (samples: number) =>
      ({ ...experiment(vi.fn()), analysis: { id: "depth", title: "Dye penetration", summary: "", fits_windows: true }, params: [WINDOWS], settings: {}, counts: { conditions: 1, suggestions: 0, samples }, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    const { unmount } = render(<RunPanel ex={depth(0)} onJump={() => {}} />);
    expect(screen.getByText("The depth ranges are fitted to the stacks once they are added.")).toBeInTheDocument();
    unmount();
    render(<RunPanel ex={depth(4)} onJump={() => {}} />);
    expect(screen.queryByText(/fitted to the stacks once/)).toBeNull();
  });

  it("says the depth ranges in slices while the stacks record no z-step and none is given, with or without a pixel size (r15 ood L4, r37 walk F-3)", () => {
    const depth = (source: string, settings: Record<string, unknown> = {}) =>
      ({ ...experiment(vi.fn()), analysis: { id: "depth", title: "Dye penetration", summary: "", fits_windows: true }, meta: { data: { voxel_size_source: source } }, params: [WINDOWS_UM], settings: { auc_windows_um: [[0, 10], "full"], ...settings }, counts: { conditions: 1, suggestions: 0, samples: 4 }, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    const { unmount } = render(<RunPanel ex={depth("z:default,y:default,x:default")} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in slices.")).toBeInTheDocument();
    unmount();
    const given = render(<RunPanel ex={depth("z:default,y:default,x:default", { z_step_um: "2" })} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in µm.")).toBeInTheDocument();
    given.unmount();
    render(<RunPanel ex={depth("z:file,y:file,x:file")} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in µm.")).toBeInTheDocument();
  });

  it("says the depth ranges in slices, not px, when the z-step is missing: from the stack's missing_axes, never its text (r33 real-data N-1)", () => {
    const depth = (data: Record<string, unknown>) =>
      ({ ...experiment(vi.fn()), analysis: { id: "depth", title: "Dye penetration", summary: "", fits_windows: true }, meta: { data }, params: [WINDOWS_UM], settings: { auc_windows_um: [[0, 10], "full"] }, counts: { conditions: 1, suggestions: 0, samples: 4 }, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    // the source text would say every axis lacks a size; the field says only z
    const { unmount } = render(<RunPanel ex={depth({ voxel_size_source: "z:default,y:default,x:default", missing_axes: ["z"] })} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in slices.")).toBeInTheDocument();
    unmount();
    render(<RunPanel ex={depth({ voxel_size_source: "z:default,y:default,x:default", missing_axes: ["z", "y", "x"] })} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in slices.")).toBeInTheDocument();
  });

  it("says the depth ranges in slices once a pixel size is given and no z-step: the settings' own fields, not the file's text (r35 prep gaps)", () => {
    const depth = (settings: Record<string, unknown>) => ({ ...experiment(vi.fn()), analysis: { id: "depth", title: "Dye penetration", summary: "", fits_windows: true }, meta: { data: { voxel_size_source: "z:default,y:default,x:default", missing_axes: ["z", "y", "x"] } }, params: [WINDOWS_UM], settings: { auc_windows_um: [[0, 10], "full"], ...settings }, counts: { conditions: 1, suggestions: 0, samples: 4 }, setSetting: () => {}, resetSettings: () => {} }) as unknown as Experiment;
    const pixel = render(<RunPanel ex={depth({ pixel_size_um: "0.5" })} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in slices.")).toBeInTheDocument();
    pixel.unmount();
    const both = render(<RunPanel ex={depth({ pixel_size_um: "0.5", z_step_um: "2" })} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in µm.")).toBeInTheDocument();
    both.unmount();
    render(<RunPanel ex={depth({})} onJump={() => {}} />);
    expect(screen.getByText("Ranges below the surface in slices.")).toBeInTheDocument();
  });
});

describe("RunPanel before the run can start", () => {
  it("counts the stacks read while they are checked, never saying it is ready", () => {
    const ex = { ...experiment(vi.fn()), checking: true, stackProgress: { done: 40, total: 158 } } as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("Checking the stacks… 40 of 158 read")).toBeInTheDocument();
    expect(screen.queryByText("Ready to run.")).toBeNull();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
  });

  it("waits while the experiment is of another dataset than the one open and the user has not said which to keep", () => {
    const ex = { ...experiment(vi.fn()), switchPending: true, openDataset: "/d/Other" } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    expect(screen.getByText(/^Choose above which experiment to keep/)).toBeInTheDocument();
    expect(screen.queryByText("Ready to run.")).toBeNull();
  });

  it("waits for stacks in it twice to be answered, never ready before", () => {
    const question = { open: true, copies: [], links: [{ paths: ["/d/a.tif", "/d/l/a.tif"], how: "link" }], across: [], copiesOpen: false, keep: () => {} };
    const ex = { ...experiment(vi.fn()), duplicateQuestion: question } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("Some stacks are in the experiment more than once: choose below to run.")).toBeInTheDocument();
    expect(screen.queryByText("Ready to run.")).toBeNull();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Leave the link out" })).toBeInTheDocument();
  });

  it("names the conditions left with no stacks and removes them on request", async () => {
    const removeConditions = vi.fn();
    const ex = { ...experiment(vi.fn()), emptyConditions: [{ id: "c2", name: "B" }, { id: "c3", name: "C" }], out: { leaveOut: () => {}, removeConditions } } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("2 conditions have no stacks and are not run: B and C.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove them" }));
    expect(removeConditions.mock.calls).toEqual([[["c2", "c3"]]]);
  });
});

describe("RunPanel: standing notes", () => {
  it("fold under one line when there are two or more, so the footer never covers the settings", () => {
    const ex = { ...experiment(vi.fn()), warning: "First note.", designNote: "Second note." } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    const fold = screen.getByText("2 notes on the stacks").closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold).getByText("First note.")).toBeInTheDocument();
  });

  it("are notes on the images when every file is a single plane (r15 ood L10)", () => {
    const ex = { ...experiment(vi.fn()), noun: "image", warning: "First note.", designNote: "Second note." } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("2 notes on the images")).toBeInTheDocument();
  });

  it("show one note as it is", () => {
    render(<RunPanel ex={{ ...experiment(vi.fn()), warning: "Only note." } as unknown as Experiment} onJump={() => {}} />);
    expect(screen.getByText("Only note.").closest("details")).toBeNull();
  });
});

describe("RunPanel", () => {
  it("asks which channel to measure when no name says, before running (r15 ood L22)", async () => {
    const run = vi.fn(() => Promise.resolve());
    const setSetting = vi.fn();
    const ask = { settings: [{ name: "channel", label: "Channel to measure", guess: 1 }], channels: [{ index: 0, name: "C1" }, { index: 1, name: "C2" }] };
    const ex = { ...experiment(run), counts: { conditions: 2, suggestions: 0 }, channelAsk: ask, setSetting } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("Ready to run. 1 question comes first: which channel to measure.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Channel to measure" })).toHaveValue("1");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Channel to measure" }), "0");
    await userEvent.click(screen.getByRole("button", { name: "Use this channel" }));
    expect(setSetting).toHaveBeenCalledWith("channel", 0);
  });

  it("asks about possible extra fields before running, says the run waits on it, and moves focus to the answers", async () => {
    const run = vi.fn(() => Promise.resolve());
    render(<RunPanel ex={experiment(run)} onJump={() => {}} />);
    // a question is still to come: never "Ready to run." above it
    expect(screen.getByText("Ready to run. 1 question comes first: extra fields.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByText("Ready to run.")).not.toBeInTheDocument();
    expect(screen.getByText("1 question before the run.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark it as an extra field" })).toHaveFocus();
    // the samples each condition keeps are always said
    expect(screen.getByText(/Marking it would leave Gel with 3 samples\./)).toBeInTheDocument();
    // each answer carries the question, so a screen reader reads it with the button
    for (const name of ["Mark it as an extra field", "Run anyway"])
      expect(screen.getByRole("button", { name })).toHaveAccessibleDescription("One possible extra field would be counted as samples. Marking it would leave Gel with 3 samples.");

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

  it("says a run name typed for one analysis is carried to another, and names it for the new one on request", async () => {
    const setTitleEdit = vi.fn();
    const base = { ...experiment(vi.fn(() => Promise.resolve())), setTitleEdit, titleEdit: null } as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={base} onJump={() => {}} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Run name" }), "x");
    expect(setTitleEdit).toHaveBeenLastCalledWith("Runx");
    expect(screen.queryByText(/^Typed for/)).toBeNull();
    const other = { ...base, titleEdit: "Runx", title: "Runx", analysis: { id: "depth", title: "Dye penetration", summary: "" } } as unknown as Experiment;
    rerender(<RunPanel ex={other} onJump={() => {}} />);
    expect(screen.getByText("Typed for Structures.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Name it for this analysis" }));
    expect(setTitleEdit).toHaveBeenLastCalledWith(null);
  });

  it("says a run name typed for one dataset's stacks is carried into a fill from another (r12)", async () => {
    const setTitleEdit = vi.fn();
    const stacks = (folder: string) => ({ folder, control: null, conditions: [{ id: "c", name: "A", color: 0, blanks: [], stacks: [{ id: "s", path: `${folder}/A/a.tif`, label: null, role: "primary", suggestion: null }] }] });
    const base = { ...experiment(vi.fn(() => Promise.resolve()), stacks("/d/One")), setTitleEdit, titleEdit: null } as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={base} onJump={() => {}} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Run name" }), "x");
    rerender(<RunPanel ex={{ ...base, titleEdit: "Runx", title: "Runx" } as unknown as Experiment} onJump={() => {}} />);
    expect(screen.queryByText(/^Typed for/)).toBeNull();
    rerender(<RunPanel ex={{ ...base, titleEdit: "Runx", title: "Runx", draft: stacks("/d/Two") } as unknown as Experiment} onJump={() => {}} />);
    expect(screen.getByText("Typed for the stacks of One.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Name it for these stacks" }));
    expect(setTitleEdit).toHaveBeenLastCalledWith(null);
  });

  it("leaves out the stacks a window reaches past in one click, saying why for the run's record", async () => {
    const leaveOut = vi.fn();
    const text = "The 0–200 µm window reaches past 2 stacks (a, b): their area covers only their own depth, so it is not comparable with deeper stacks.";
    const base = experiment(vi.fn(() => Promise.resolve()));
    // with other notes folded beside it (r13 paper M6): the sentence and its remedy stay in view, never in the fold
    const ex = { ...base, warning: "First note.", designNote: "Second note.", channelNotes: [text], shallow: [{ window: "0–200", ids: ["a", "b"], text }], out: { ...base.out, leaveOut } } as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText("2 notes on the stacks")).toBeInTheDocument();
    const remedy = screen.getByRole("button", { name: "Leave these 2 stacks out" });
    expect(remedy.closest("details")).toBeNull();
    expect(screen.getByText(text).closest("details")).toBeNull();
    await userEvent.click(remedy);
    expect(leaveOut).toHaveBeenCalledWith(["a", "b"], "shallower than the 0–200 µm window");
  });

  it("asks before measuring depth from the first slice of stacks that seem to start above the sample", async () => {
    const run = vi.fn(() => Promise.resolve());
    const setSetting = vi.fn();
    const depth = { ...experiment(run), manifestKind: "depth", kind: "depth", counts: { conditions: 2, suggestions: 0 }, aboveGel: ["/d/A/s1.tif", "/d/A/s2.tif"], setSetting } as unknown as Experiment;
    render(<RunPanel ex={depth} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    // said once, in the question: the settings do not say it again
    expect(screen.getAllByText(/2 stacks seem to start above the sample/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Detect surface" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Detect surface" }));
    expect(setSetting).toHaveBeenCalledWith("surface", "detect");
    // answered, the run goes on with the surface detected: one Run, however many questions
    expect(run).toHaveBeenCalledOnce();
    // run as set, once asked: the same stacks are not asked about again
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Run from the first slice" }));
    expect(run).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("says several short blanks once, each blank behind a disclosure", () => {
    const items = ["The blank b1.oib of 4h has 100 slices, fewer than its 2 stacks (101 slices).", "The blank b1.oib of 12 h has 100 slices, fewer than its 2 stacks (101 slices)."];
    const ex = { ...experiment(vi.fn(() => Promise.resolve())), blankNotes: [{ text: "1 blank ends above 4 stacks of their condition, by up to 4.8 µm (1 slice).", items, tone: "info" }] } as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getAllByText(/blank ends above/)).toHaveLength(1);
    expect(screen.getByText("Show the 2 blanks")).toBeInTheDocument();
    expect(screen.getByText(items[1]!)).toBeInTheDocument();
  });

  it("swaps short blanks for the deep ones set aside in one click", async () => {
    const dispatch = vi.fn();
    const swap = { blanks: { c1: ["/d/1 no fluo2.oib"] }, names: ["1 no fluo2.oib"] };
    const note = { text: "1 blank ends above 2 stacks of their condition, by up to 336 µm (70 slices).", items: [], tone: "warn" as const, short: true, swap };
    const ex = { ...experiment(vi.fn(() => Promise.resolve())), dispatch, blankNotes: [note] } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText(/It was found with these conditions and reach as deep as their stacks/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use 1 no fluo2.oib instead" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "useBlanks", blanks: swap.blanks });
  });
});

describe("RunPanel: files that cannot be read", () => {
  it("holds the run, and leaves them out in one click", async () => {
    const leaveOut = vi.fn();
    const bad = { text: "", conditionId: "c1", conditionIds: ["c1"], stackIds: ["b", "c"], blank: false, unreadable: true };
    const blocked = "2 files cannot be read. Leave them out to run the rest.";
    const ex = { ...experiment(vi.fn(() => Promise.resolve())), blocked, mapped: [bad], leaveOutUnreadable: leaveOut } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    expect(screen.getByText(blocked)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Leave them out" }));
    expect(leaveOut).toHaveBeenCalledWith(["b", "c"]);
  });

  it("gives a condition with nothing to measure and files that cannot be read each their own notice and answer (r15 ood N9)", async () => {
    const leaveOut = vi.fn();
    const removeConditions = vi.fn();
    const draft = { conditions: [{ ...OK_DRAFT.conditions[0]!, id: "c1", name: "Good A" }, { id: "c2", name: "Only broken", color: 1, blanks: [], stacks: [stack("x")] }], folder: null, control: null };
    const files = { text: "", conditionId: "c1", conditionIds: ["c1"], stackIds: ["b", "c"], blank: false, unreadable: true };
    const whole = { text: "", conditionId: "c2", conditionIds: ["c2"], stackIds: ["x"], blank: false, unreadable: true, whole: true };
    const blocked = "Nothing in Only broken can be measured: leave it out to run the rest. 2 files cannot be read. Leave them out to run the rest.";
    const ex = { ...experiment(vi.fn(() => Promise.resolve()), draft), blocked, mapped: [files, whole], checklist: [{ key: "1", text: "", condition: { id: "c1", name: "Good A", color: "" } }], leaveOutUnreadable: leaveOut, out: { removeConditions } } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    const broken = screen.getByText("Nothing in Only broken can be measured: leave it out to run the rest.");
    const unread = screen.getByText("2 files cannot be read. Leave them out to run the rest.");
    expect(broken).not.toBe(unread);
    // never "Show Good A" nor "Leave them out" beside the sentence about Only broken
    expect(screen.queryByRole("button", { name: "See why in Good A" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Leave Only broken out" }));
    expect(removeConditions).toHaveBeenCalledWith(["c2"]);
    await userEvent.click(screen.getByRole("button", { name: "Leave them out" }));
    expect(leaveOut).toHaveBeenCalledWith(["b", "c"]);
  });

  it("keeps focus in the footer while the rest is checked, then hands it to Run", async () => {
    const bad = { text: "", conditionId: "c1", conditionIds: ["c1"], stackIds: ["b"], blank: false, unreadable: true };
    const base = experiment(vi.fn(() => Promise.resolve()));
    const blocked = { ...base, blocked: "1 file cannot be read. Leave it out to run the rest.", mapped: [bad], leaveOutUnreadable: vi.fn() } as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={blocked} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    rerender(<RunPanel ex={{ ...base, checking: true } as Experiment} onJump={() => {}} />);
    expect(screen.getByText("Checking the experiment…").parentElement).toHaveFocus();
    rerender(<RunPanel ex={base} onJump={() => {}} />);
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
  });
});

describe("RunPanel: notes on the stacks", () => {
  it("shows them once the check is final, never one by one while it runs (r13 desktop X6)", () => {
    const base = { ...experiment(vi.fn(() => Promise.resolve())), warning: "Sizes are fitted to the pixels." } as unknown as Experiment;
    const { rerender } = render(<RunPanel ex={{ ...base, checking: true } as Experiment} onJump={() => {}} />);
    expect(screen.getByText("Checking the experiment…")).toBeInTheDocument();
    expect(screen.queryByText("Sizes are fitted to the pixels.")).toBeNull();
    rerender(<RunPanel ex={base} onJump={() => {}} />);
    expect(screen.getByText("Sizes are fitted to the pixels.")).toBeInTheDocument();
  });
});

describe("RunPanel: stacks on other channels, before Run is pressed", () => {
  const NOTE = "GelMA 5 days (1): no channel name shows a live or dead dye (channels: DAPI, Alexa Fluor 647), and the channel left for dead is a nuclear stain or transmitted light, so it cannot be measured until its dead channel is chosen.";
  const odd = [{ stackId: "a", label: "GelMA 5 days (1)", sentence: NOTE, condition: "GelMA 5 days", note: "cannot be measured", channels: ["DAPI", "Alexa Fluor 647"] }];
  const base = { ...experiment(vi.fn(() => Promise.resolve())), counts: { conditions: 2, suggestions: 0 }, channelNotes: [NOTE], oddChannels: odd } as unknown as Experiment;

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

describe("RunPanel: files that look like blanks", () => {
  const folderStacks = [
    { path: "/d/Vehicle/Control 1.tif", condition: "Vehicle" },
    { path: "/d/Vehicle/Control 2.tif", condition: "Vehicle" },
    { path: "/d/Treated/t1.tif", condition: "Treated" },
    { path: "/d/Treated/blank.tif", condition: "Treated" },
  ];
  // a folder run (3D network and coverage) over those files
  const groupedRun = (run: (leaveOut?: readonly string[]) => Promise<void>, stacks = folderStacks) =>
    ({ ...experiment(run as () => Promise<void>, emptyDraft()), manifestKind: null, sheetKind: "quant3d", analysis: { id: "quant3d", title: "3D", summary: "" }, counts: { conditions: 0, suggestions: 0 }, blankAsk: blankQuestion(stacks) }) as unknown as Experiment;

  it("asks before the run, lists the files and each condition's n either way, and offers keeping them first", async () => {
    const run = vi.fn((_leaveOut?: readonly string[]) => Promise.resolve());
    render(<RunPanel ex={groupedRun(run)} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByText("1 question before the run.")).toBeInTheDocument();
    expect(screen.getByText("3 files look like blanks (Control 1.tif, Control 2.tif, …).")).toBeInTheDocument();
    expect(screen.getByText("Blanks or samples? Nothing is assumed from a name. As blanks, they are left out of the samples.")).toBeInTheDocument();
    const files = within(screen.getByRole("list", { name: "Files that look like blanks" })).getAllByRole("listitem");
    expect(files.map((li) => li.textContent)).toEqual(["Vehicle/Control 1.tif", "Vehicle/Control 2.tif", "Treated/blank.tif"]);
    const ns = within(screen.getByRole("list", { name: "Samples per condition" })).getAllByRole("listitem");
    expect(ns.map((li) => li.textContent)).toEqual(["Vehicle: 2 samples if kept, no samples if used as blanks", "Treated: 2 samples if kept, 1 sample if used as blanks"]);
    expect(screen.getByRole("button", { name: "Keep as samples" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Run" })).toHaveAttribute("aria-describedby", "run-blanks");
    // each answer carries the question, so a screen reader reads it with the button
    for (const name of ["Keep as samples", "Use as blanks"])
      expect(screen.getByRole("button", { name })).toHaveAccessibleDescription("3 files look like blanks (Control 1.tif, Control 2.tif, …). Blanks or samples? Nothing is assumed from a name. As blanks, they are left out of the samples.");

    await userEvent.click(screen.getByRole("button", { name: "Keep as samples" }));
    expect(run).toHaveBeenCalledWith([], {});
    // answered: the next run asks nothing
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("sends the files chosen as blanks to the run, which leaves them out of the samples", async () => {
    const run = vi.fn((_leaveOut?: readonly string[]) => Promise.resolve());
    render(<RunPanel ex={groupedRun(run)} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    // pressing Run again never answers for the user
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Use as blanks" }));
    expect(run).toHaveBeenCalledWith(["/d/Vehicle/Control 1.tif", "/d/Vehicle/Control 2.tif", "/d/Treated/blank.tif"], {});
  });

  it("asks about a file named just control beside other stacks, suggesting nothing, and the menu's Run asks too", async () => {
    const run = vi.fn((_leaveOut?: readonly string[]) => Promise.resolve());
    render(<RunPanel ex={groupedRun(run, [{ path: "/d/A/control.oib", condition: "A" }, { path: "/d/A/s1.oib", condition: "A" }])} onJump={() => {}} />);
    act(() => runCommand(() => {}));
    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByText(/Suggested:/)).toBeNull();
    expect(screen.getByRole("button", { name: "Use as a blank" })).toBeInTheDocument();
  });

  it("in an experiment, makes the files their condition's blanks (or leaves them out), then goes on to the run", async () => {
    const run = vi.fn(() => Promise.resolve());
    const dispatch = vi.fn();
    const draft = { conditions: [{ id: "c1", name: "Vehicle", color: 0, blanks: [], stacks: [stack("Control 1"), stack("s2")] }], folder: null, control: null };
    const stacks = [{ path: "/d/Control 1.tif", condition: "Vehicle" }, { path: "/d/s2.tif", condition: "Vehicle" }];
    const ex = (blanksUsed: boolean) => ({ ...experiment(run, draft), counts: { conditions: 1, suggestions: 0 }, blanksUsed, dispatch, blankAsk: blankQuestion(stacks) }) as unknown as Experiment;
    const { unmount } = render(<RunPanel ex={ex(true)} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Use as a blank" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "stacksToBlanks", paths: ["/d/Control 1.tif"] });
    // one Run, however many questions: the answer's change in, the run goes on
    expect(run).toHaveBeenCalledOnce();
    unmount();

    render(<RunPanel ex={ex(false)} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Use as a blank" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeStacks", stackIds: ["Control 1"], why: { "Control 1": "named like a blank (no-dye) stack, and this analysis takes no blank" } });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("asks about extra fields first, then about the blanks", async () => {
    const run = vi.fn(() => Promise.resolve());
    const ex = { ...experiment(run), blankAsk: blankQuestion([{ path: "/d/blank.tif", condition: "Gel" }, { path: "/d/a.tif", condition: "Gel" }]) } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Keep as a sample" }));
    expect(run).toHaveBeenCalledWith([], {});
  });

  it("goes on from marking the extra fields to the blanks, and runs on the last answer: one Run (M4)", async () => {
    const run = vi.fn(() => Promise.resolve());
    const dispatch = vi.fn();
    const ex = { ...experiment(run), dispatch, blankAsk: blankQuestion([{ path: "/d/blank.tif", condition: "Gel" }, { path: "/d/a.tif", condition: "Gel" }]) } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    // never "One question" of two
    expect(screen.getByText("Question 1 of 2 before the run.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark it as an extra field" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "acceptSuggestions" });
    // counted on, never back to an unnumbered line mid-way
    expect(screen.getByText("Question 2 of 2 before the run.")).toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Keep as a sample" }));
    expect(run).toHaveBeenCalledOnce();
  });

  // W53: a blank copied into each condition, for an analysis that takes none: which are blanks comes before which copy to keep
  const copiedBlank = () => {
    const draft = {
      conditions: [
        { id: "a", name: "Gel A", color: 0, blanks: [], stacks: [stack("A/blank"), stack("A/s1"), stack("A/s2")] },
        { id: "b", name: "Gel B", color: 1, blanks: [], stacks: [stack("B/blank"), stack("B/s1"), stack("B/s2")] },
      ],
      folder: null,
      control: null,
    };
    const group = { paths: ["/d/A/blank.tif", "/d/B/blank.tif"], how: "copy" as const };
    const duplicateQuestion = { open: true, copies: [], links: [], across: [{ conditions: ["Gel A", "Gel B"], how: "copy", groups: [{ group, at: [[group.paths[0], "Gel A"], [group.paths[1], "Gel B"]] }] }], copiesOpen: false, keep: () => {} };
    const runStacksOf = draft.conditions.flatMap((c) => c.stacks.map((s) => ({ path: s.path, condition: c.name })));
    return { draft, duplicateQuestion, blankAsk: blankQuestion(runStacksOf), counts: { conditions: 2, suggestions: 0 }, blanksUsed: false };
  };

  it("asks which files are blanks before which copy to keep, and answering it never runs", async () => {
    const run = vi.fn(() => Promise.resolve());
    const dispatch = vi.fn();
    const ex = { ...experiment(run), ...copiedBlank(), dispatch } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    // asked at once, Run waiting; the copies question folded under the notes until it is answered
    expect(screen.getByRole("button", { name: "Use as blanks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Keep in Gel A" })).not.toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Use as blanks" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "removeStacks", stackIds: ["A/blank", "B/blank"], why: { "A/blank": "named like a blank (no-dye) stack, and this analysis takes no blank", "B/blank": "named like a blank (no-dye) stack, and this analysis takes no blank" } });
    expect(run).not.toHaveBeenCalled();
  });

  it("in a folder analysis, the files answered as blanks are no copies to ask about", async () => {
    const run = vi.fn(() => Promise.resolve());
    const ex = { ...experiment(run), ...copiedBlank(), manifestKind: null, sheetKind: "quant3d", analysis: { id: "quant3d", title: "3D", summary: "" } } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Use as blanks" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Keep in Gel A" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(run).toHaveBeenCalledWith(["/d/A/blank.tif", "/d/B/blank.tif"], {});
  });
});

describe("RunPanel: files named like label images or masks", () => {
  it("in an experiment, takes the marked stacks out of the run, or runs them as samples", async () => {
    const run = vi.fn(() => Promise.resolve());
    const dispatch = vi.fn();
    const draft = { conditions: [{ id: "c1", name: "A", color: 0, blanks: [], stacks: [{ ...stack("X 1 mask"), labels: true }, stack("X 1")] }], folder: null, control: null };
    const ex = { ...experiment(run, draft), counts: { conditions: 1, suggestions: 0 }, dispatch } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByText(/X 1 mask.tif looks like a label image or mask/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "removeStacks", stackIds: ["X 1 mask"], why: { "X 1 mask": "a label image or mask, not an image to measure" } });
    // the stacks out, the run goes on
    expect(run).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Measure it as a sample" }));
    expect(run).toHaveBeenLastCalledWith([], {});
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("RunPanel: an output folder inside the data", () => {
  it("asks first in the footer, as an alert dialog above the notes, its safe answer focused", async () => {
    const setOutputBase = vi.fn();
    const confirmDataFolder = vi.fn();
    const keepInRuns = vi.fn();
    const ex = {
      ...experiment(vi.fn()),
      outputBase: "/lab/Gel set",
      outputPreview: "/lab/Gel set/FluoroStats domains 2026-12-11 082203 1iqn",
      warning: "A standing note on the stacks.",
      dataAsk: "“FluoroStats domains …” is inside “Gel set”, a folder this run reads its data from.",
      setOutputBase,
      clearSubmitError: vi.fn(),
      confirmDataFolder,
      keepInRuns,
    } as unknown as Experiment;
    render(<RunPanel ex={ex} onJump={() => {}} />);
    const ask = screen.getByRole("alertdialog", { name: "Save into your data?" });
    expect(ask).toHaveTextContent("a folder this run reads its data from");
    // first in the footer's notes: never under them, out of view
    const notes = screen.getByRole("region", { name: "Run notes" });
    expect(notes.firstElementChild).toBe(ask);
    // the app's runs folder by its one name, as "Save in" and Settings say it
    const keep = within(ask).getByRole("button", { name: "Keep in “FluoroStats runs”" });
    expect(keep).toHaveFocus();
    expect(screen.getByRole("radiogroup", { name: "Save results in" })).toHaveTextContent("FluoroStats runs");
    await userEvent.click(within(ask).getByRole("button", { name: "Save into “Gel set”" }));
    expect(confirmDataFolder).toHaveBeenCalledTimes(1);
    // the status line says why nothing runs, and Run waits for the answer: one primary action in the region
    expect(screen.getByText(DATA_ASK_STATUS)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
    // keeping the files with the app's runs runs it there, as "Save into" runs it in the data
    await userEvent.click(keep);
    expect(setOutputBase).toHaveBeenCalledWith(null);
    expect(keepInRuns).toHaveBeenCalledTimes(1);
  });
});
