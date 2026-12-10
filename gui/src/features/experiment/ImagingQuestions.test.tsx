import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { imagingAsks } from "./ImagingQuestions";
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
    submitError: [],
    submitting: false,
    runLabel: "Run",
    run: vi.fn(() => Promise.resolve()),
    dispatch: vi.fn(),
    mapped: [],
    oddChannels: [],
    channelNotes: [],
    out: { leaveOut: vi.fn() },
    duplicates: [],
    leaveOutPaths: vi.fn(),
    settings: {},
    setSetting: vi.fn(),
    ...over,
  }) as unknown as Experiment;

const asks = { timeLapse: { n: 2, points: 5 }, uncalibrated: { n: 1, z: true } };

describe("what the stacks' thumbnails say a run must ask", () => {
  it("counts the time-lapses and the files without a pixel size", () => {
    const im = (over: Partial<Imaging>): Imaging => ({ shape: [1, 4, 8, 8], voxel_um: [1, 1, 1], calibrated: true, channels: [], constant: null, ...over });
    const map = new Map([
      ["a", im({ time_points: 3 })],
      ["b", im({ time_points: 7, calibrated: false, shape: [1, 1, 8, 8] })],
      ["c", im({})],
    ]);
    expect(imagingAsks(map)).toEqual({ timeLapse: { n: 2, points: 7 }, uncalibrated: { n: 1, z: false } });
    expect(imagingAsks(new Map())).toEqual({ timeLapse: { n: 0, points: 0 }, uncalibrated: { n: 0, z: false } });
  });
});

describe("Run's questions about time-lapses and files without a pixel size", () => {
  it("asks which time to measure, then for the pixel size, and runs with both answers", async () => {
    const ex = experiment({ imagingAsks: asks });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByText(/2 files are a time-lapse \(up to 5 time points\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "The first time point" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "The maximum over time" }));
    expect(ex.setSetting).toHaveBeenCalledWith("time_points", "max");
    expect(ex.run).not.toHaveBeenCalled();
    expect(screen.getByText(/1 file is without a pixel size/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this size" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "Pixel size (µm)" }), "0,5");
    await userEvent.type(screen.getByRole("textbox", { name: "Z-step (µm)" }), "2");
    await userEvent.click(screen.getByRole("button", { name: "Use this size" }));
    expect(ex.setSetting).toHaveBeenCalledWith("pixel_size_um", "0.5");
    expect(ex.run).toHaveBeenCalledWith([], null, { pixel_size_um: "0.5", z_step_um: "2" });
  });

  it("measures in pixels when asked", async () => {
    const ex = experiment({ imagingAsks: { ...asks, timeLapse: { n: 0, points: 0 } } });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("button", { name: "Measure in pixels" }));
    expect(ex.run).toHaveBeenCalledWith([], null, {});
  });

  it("does not ask for a pixel size the settings already give", async () => {
    const ex = experiment({ imagingAsks: { ...asks, timeLapse: { n: 0, points: 0 } }, settings: { pixel_size_um: "0.3" } });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(ex.run).toHaveBeenCalledOnce();
  });
});
