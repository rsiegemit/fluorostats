// Files of a few planes that do not say whether they are z-slices or channels: Explore and Run ask, never take z
// silently, and the answer goes to the server and with the run (r14 ood M5).
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import type { StackMeta } from "@/api/types";
import { ExplorePlanes, planesQuestionText } from "@/features/analyze/PlanesQuestion";
import { planesAsk } from "./ImagingQuestions";
import { RunPanel } from "./RunPanel";
import type { Imaging } from "./thumbs";
import type { Experiment } from "./useExperiment";

const stack = (id: string) => ({ id, path: `/d/${id}.tif`, label: null, role: "primary", suggestion: null });
const cond = (id: string, ids: string[]) => ({ id, name: id, color: 0, blanks: [], stacks: ids.map(stack) });
const experiment = (over: Partial<Record<string, unknown>>) =>
  ({
    draft: { conditions: [cond("A", ["a"]), cond("B", ["b"])], folder: null, control: null },
    analysis: { id: "quant2d", title: "2D", summary: "" },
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
    manifestKind: null,
    sheetKind: "quant2d",
    blanksUsed: false,
    counts: { conditions: 2, suggestions: 0 },
    summary: "",
    kind: "quant2d",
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
    emptyConditions: [],
    stackProgress: { done: 0, total: 0 },
    leaveOutPaths: vi.fn(),
    settings: {},
    setSetting: vi.fn(),
    ...over,
  }) as unknown as Experiment;

const im = (over: Partial<Imaging>): Imaging => ({ shape: [1, 7, 8, 8], voxel_um: [1, 1, 1], calibrated: true, channels: [], constant: null, ...over });

describe("files that do not name their planes", () => {
  it("are counted with the most planes one has", () => {
    const map = new Map([
      ["/d/a.tif", im({ unlabelled_planes: 7 })],
      ["/d/b.tif", im({ unlabelled_planes: 3 })],
      ["/d/c.tif", im({})],
    ]);
    expect(planesAsk(map)).toEqual({ n: 2, most: 7, paths: ["/d/a.tif", "/d/b.tif"] });
    expect(planesQuestionText(1, 7)).toBe("This file does not say whether its 7 planes are z-slices of one stack or channels of one image. Which are they?");
    expect(planesQuestionText(2, 7)).toMatch(/^2 files do not say whether their planes \(up to 7\) are/);
  });

  it("are asked about in Explore until answered, the answer told to the server", async () => {
    const said = vi.spyOn(api, "answerPlanes").mockResolvedValue({ paths: ["/d/a.tif"], planes: "channels" });
    const meta = { unlabelled_planes: 7, planes: null } as unknown as StackMeta;
    const { rerender } = render(<ExplorePlanes path="/d/a.tif" meta={meta} />);
    await userEvent.click(screen.getByRole("button", { name: "Channels of one image" }));
    await waitFor(() => expect(said).toHaveBeenCalledWith(["/d/a.tif"], "channels"));
    rerender(<ExplorePlanes path="/d/a.tif" meta={{ ...meta, planes: "channels" }} />);
    expect(screen.queryByRole("button", { name: "Channels of one image" })).toBeNull();
    said.mockRestore();
  });

  it("can be answered again in Explore, the new answer told to the server (r15 walk N16)", async () => {
    const said = vi.spyOn(api, "answerPlanes").mockResolvedValue({ paths: ["/d/a.tif"], planes: "z" });
    const meta = { unlabelled_planes: 7, planes: "channels" } as unknown as StackMeta;
    render(<ExplorePlanes path="/d/a.tif" meta={meta} />);
    expect(screen.getByText("Its 7 planes are read as channels of one image.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Read as z-slices of one stack" }));
    await waitFor(() => expect(said).toHaveBeenCalledWith(["/d/a.tif"], "z"));
    said.mockRestore();
  });

  it("are asked about in Run before it is pressed, even while the experiment is blocked, and the answer is the run's", async () => {
    const said = vi.spyOn(api, "answerPlanes").mockResolvedValue({ paths: ["/d/a.tif", "/d/b.tif"], planes: "channels" });
    const asks = { timeLapse: { n: 0, points: 0, byPath: {} }, uncalibrated: { n: 0, z: false, paths: [] }, planes: { n: 2, most: 7, paths: ["/d/a.tif", "/d/b.tif"] } };
    const ex = experiment({ imagingAsks: asks, blocked: "Nothing to measure: the stacks are z-stacks." });
    render(<RunPanel ex={ex} onJump={() => {}} />);
    expect(screen.getByText(/2 files do not say whether their planes \(up to 7\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Channels of one image" }));
    await waitFor(() => expect(ex.setSetting).toHaveBeenCalledWith("planes", "channels"));
    expect(said).toHaveBeenCalledWith(["/d/a.tif", "/d/b.tif"], "channels");
    // answered before Run was pressed: nothing runs yet
    expect(ex.run).not.toHaveBeenCalled();
    said.mockRestore();
  });
});
