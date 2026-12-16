import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import { CalibrationQuestion, imagingAsks, TimeLapseQuestion } from "./ImagingQuestions";
import { RunPanel } from "./RunPanel";
import type { Imaging } from "./thumbs";
import type { Experiment } from "./useExperiment";

const stack = (id: string) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion: null });
const cond = (id: string, ids: string[]) => ({ id, name: id, color: 0, blanks: [], stacks: ids.map(stack) });

// only what the panel reads
const experiment = (over: Partial<Record<string, unknown>>) =>
  ({
    draft: { conditions: [cond("A", ["a"]), cond("B", ["b"])], folder: null, control: null },
    analysis: { id: "quant3d", title: "3D", summary: "" },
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
    manifestKind: "depth",
    sheetKind: "depth",
    blanksUsed: false,
    counts: { conditions: 2, suggestions: 0 },
    summary: "",
    kind: "depth",
    runCount: 2,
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
    settings: {},
    setSetting: vi.fn(),
    ...over,
  }) as unknown as Experiment;

const asks = { timeLapse: { n: 2, points: 5, byPath: { "/d/a.tif": 5, "/d/b.tif": 3 } }, uncalibrated: { n: 1, z: true, paths: ["/d/a.tif"] } };
const noLapse = { ...asks, timeLapse: { n: 0, points: 0, byPath: {} } };

// answers are remembered per data folder: every test starts with none
beforeEach(() => window.localStorage.clear());

describe("what the stacks' thumbnails say a run must ask", () => {
  it("counts the time-lapses and the files without a pixel size", () => {
    const im = (over: Partial<Imaging>): Imaging => ({ shape: [1, 4, 8, 8], voxel_um: [1, 1, 1], calibrated: true, channels: [], constant: null, ...over });
    const map = new Map([
      ["a", im({ time_points: 3 })],
      ["b", im({ time_points: 7, calibrated: false, shape: [1, 1, 8, 8], unit: "furlong" })],
      ["c", im({})],
    ]);
    // r27 N24: the unit a file's size is in that the program does not read goes with the question
    expect(imagingAsks(map)).toEqual({ timeLapse: { n: 2, points: 7, byPath: { a: 3, b: 7 } }, uncalibrated: { n: 1, z: false, xy: true, inPlane: [], paths: ["b"], others: 2, units: ["furlong"] } });
    expect(imagingAsks(new Map())).toEqual({ timeLapse: { n: 0, points: 0, byPath: {} }, uncalibrated: { n: 0, z: false, xy: false, inPlane: [], paths: [], others: 0, units: [] } });
  });
});

describe("Run's questions about time-lapses and files without a pixel size", () => {
  // under a full suite's load each step waits for what it acts on, never for a fixed time (it failed under load, passed alone)
  it("asks which time to measure, then for the pixel size, and runs with both answers", { timeout: 20_000 }, async () => {
    const user = userEvent.setup();
    const ex = experiment({ imagingAsks: asks });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Run" }));
    expect(await screen.findByText(/2 files are a time-lapse \(up to 5 time points\)/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "The first time point" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "The maximum over time" }));
    expect(ex.setSetting).toHaveBeenCalledWith("time_points", "max");
    expect(ex.run).not.toHaveBeenCalled();
    expect(await screen.findByText(/1 file is without a pixel size/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this size" })).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Pixel size (µm)" }), "0,5");
    await user.type(screen.getByRole("textbox", { name: "Z-step (µm)" }), "2");
    await waitFor(() => expect(screen.getByRole("button", { name: "Use this size" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Use this size" }));
    await waitFor(() => expect(ex.run).toHaveBeenCalledWith([], { time_points: "max", pixel_size_um: "0.5", z_step_um: "2" }));
    expect(ex.setSetting).toHaveBeenCalledWith("pixel_size_um", "0.5");
  });

  it("waits for the checks an answer starts, then asks the question they raise, never running past it", async () => {
    const lapse = { ...asks, uncalibrated: { n: 0, z: false, paths: [] } };
    const before = experiment({ imagingAsks: lapse });
    const { rerender } = render(<RunPanel ex={before} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    // the answer changes the settings, and the experiment is checked again with them before anything goes on
    fireEvent.click(screen.getByRole("button", { name: "The maximum over time" }));
    const checking = { ...before, checking: true, settings: { time_points: "max" } } as Experiment;
    rerender(<RunPanel ex={checking} onJump={() => {}} />);
    expect(before.run).not.toHaveBeenCalled();
    expect(screen.queryByText(/Ready to run/)).toBeNull();
    // checked: two stacks seem to start above the sample, which is asked before the run
    rerender(<RunPanel ex={{ ...checking, checking: false, aboveGel: ["/d/a.tif", "/d/b.tif"] } as Experiment} onJump={() => {}} />);
    expect(await screen.findByText(/2 stacks seem to start above the sample/)).toBeInTheDocument();
    expect(before.run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Run from the first slice" }));
    expect(before.run).toHaveBeenCalledOnce();
  });

  it("measures in pixels when asked", async () => {
    const ex = experiment({ imagingAsks: noLapse });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Measure in pixels and slices" }));
    expect(ex.run).toHaveBeenCalledWith([], {});
  });

  it("does not ask for a pixel size the settings already give", async () => {
    // files that lack only the pixel size (2D images, or stacks with a z-step); one that lacks the z-step too is still asked for it (r38 real-data N2)
    const ex = experiment({ imagingAsks: { ...noLapse, uncalibrated: { ...noLapse.uncalibrated, z: false } }, settings: { pixel_size_um: "0.3" } });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });

  it("leaves the files out with the reason of the question, never as copies (r38 synthetic N1)", async () => {
    const zOnly = { ...noLapse, uncalibrated: { n: 3, z: true, xy: false, paths: ["/d/a.tif", "/d/b.tif", "/d/c.tif"], others: 6 } };
    const ex = experiment({ imagingAsks: zOnly });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave the 3 out" }));
    expect(ex.leaveOutPaths).toHaveBeenCalledWith(["/d/a.tif", "/d/b.tif", "/d/c.tif"], "no z-step recorded or given");
  });

  it("asks for the z-step of stacks that lack it too, beside a pixel size the settings give (r38 real-data N2)", async () => {
    const ex = experiment({ imagingAsks: noLapse, settings: { pixel_size_um: "0.3" } });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Z-step (µm)" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Pixel size (µm)" })).toBeNull();
  });

  it("asks once per data folder: the answers go with later runs until its files change", async () => {
    const first = experiment({ imagingAsks: asks });
    const { unmount } = render(<RunPanel ex={first} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "The maximum over time" }));
    await userEvent.click(screen.getByRole("button", { name: "Measure in pixels and slices" }));
    unmount();
    const again = experiment({ imagingAsks: asks });
    const later = render(<RunPanel ex={again} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(again.run).toHaveBeenCalledWith([], { time_points: "max" });
    later.unmount();
    const changed = experiment({ imagingAsks: { ...asks, timeLapse: { ...asks.timeLapse, byPath: { "/d/a.tif": 5, "/d/c.tif": 4 } } } });
    render(<RunPanel ex={changed} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(changed.run).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Each time point, as a sample" })).toBeInTheDocument();
  });

  it("offers time as the condition, first when the files are a time series of the same samples", async () => {
    const series = { ...asks, timeLapse: { n: 2, points: 4, byPath: { "/d/a.tif": 4, "/d/b.tif": 4 } }, uncalibrated: { n: 0, z: false, paths: [] } };
    const ex = experiment({ imagingAsks: series });
    const { unmount } = render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("button", { name: "Time as the condition" })).toHaveFocus();
    expect(screen.getByText(/which the tests take as independent samples/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Time as the condition" }));
    expect(ex.dispatch).toHaveBeenCalledWith({ type: "timeAsCondition", points: { "/d/a.tif": 4, "/d/b.tif": 4 } });
    expect(ex.run).not.toHaveBeenCalled();
    unmount();
    window.localStorage.clear();
    // files of other lengths are no one series: the first time point keeps the focus
    render(<RunPanel ex={experiment({ imagingAsks: { ...asks, uncalibrated: { n: 0, z: false, paths: [] } } })} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("button", { name: "The first time point" })).toHaveFocus();
  });

  it("in an experiment, splits each time-lapse into a stack per time point, for Run to be pressed again", async () => {
    const ex = experiment({ imagingAsks: { ...asks, uncalibrated: { n: 0, z: false, paths: [] } } });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Each time point, as a sample" }));
    expect(ex.dispatch).toHaveBeenCalledWith({ type: "eachTimePoint", points: { "/d/a.tif": 5, "/d/b.tif": 3 } });
    expect(ex.run).not.toHaveBeenCalled();
  });

  it("a folder analysis on the experiment measures each time point as asked", async () => {
    const ex = experiment({ imagingAsks: { ...asks, uncalibrated: { n: 0, z: false, paths: [] } }, manifestKind: null, sheetKind: "quant3d", kind: "quant3d" });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Each time point, as a sample" }));
    expect(ex.run).toHaveBeenCalledWith([], { time_points: "each" });
  });

  it("a folder analysis on the experiment (single planes over time) makes time its condition too (r12 ood M12)", async () => {
    const series = { ...asks, timeLapse: { n: 2, points: 4, byPath: { "/d/a.tif": 4, "/d/b.tif": 4 } }, uncalibrated: { n: 0, z: false, paths: [] } };
    const ex = experiment({ imagingAsks: series, manifestKind: null, sheetKind: "quant2d", kind: "quant2d" });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Time as the condition" }));
    expect(ex.dispatch).toHaveBeenCalledWith({ type: "timeAsCondition", points: { "/d/a.tif": 4, "/d/b.tif": 4 } });
    expect(ex.run).not.toHaveBeenCalled();
  });
});

describe("Run's question on time-lapses", () => {
  it("says what each answer measures, with time as the condition where the analysis can make it", () => {
    const view = render(<TimeLapseQuestion n={1} points={12} onChoose={() => {}} />);
    expect(screen.getByText(/the maximum over time measure each file once; each time point as a sample counts one file several times/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Time as the condition" })).toBeNull();
    view.unmount();
    render(<TimeLapseQuestion n={2} points={12} onChoose={() => {}} asConditions series />);
    expect(screen.getByRole("button", { name: "Time as the condition" })).toHaveFocus();
    expect(screen.getByText(/Time as the condition makes each time point a condition/)).toBeInTheDocument();
  });
});

describe("the button that measures in the units the files give", () => {
  it("names the axes still missing: pixels, pixels and slices, or slices (r38 app-real N5)", () => {
    const names = (props: { z: boolean; xy?: boolean }) => {
      const view = render(<CalibrationQuestion n={2} onGive={vi.fn()} onPixels={vi.fn()} {...props} />);
      const found = screen.getAllByRole("button").map((b) => b.textContent).filter((t) => t?.startsWith("Measure in"));
      view.unmount();
      return found;
    };
    expect(names({ z: false })).toEqual(["Measure in pixels"]);
    expect(names({ z: true })).toEqual(["Measure in pixels and slices"]);
    expect(names({ z: true, xy: false })).toEqual(["Measure in slices"]);
  });
});

// Regression (r19 N8): "Measure in pixels" beside calibrated files led to a run the engine refuses (the files mix units)
describe("the pixel-size question when other files have one", () => {
  it("offers the size or leaving the files out, never a run in pixels beside files in µm", async () => {
    const onLeaveOut = vi.fn();
    render(<CalibrationQuestion n={3} z={false} others={6} onGive={vi.fn()} onPixels={vi.fn()} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText(/3 files are without a pixel size, and 6 others have one/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Measure in pixels" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Leave the 3 out" }));
    expect(onLeaveOut).toHaveBeenCalledOnce();
  });
});
