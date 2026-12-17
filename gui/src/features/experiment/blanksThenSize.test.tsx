// r41 extrusion: on a folder analysis, "Use as blanks" ran at once, past the pixel-size question that "Question 1 of 2"
// announced; the questions after it are asked in order, and the run takes the blanks answered.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Experiment } from "./useExperiment";
import { useRunQuestions } from "./useRunQuestions";

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const blanks = ["/d/A/blank.tif", "/d/B/blank.tif"];
const bare = ["/d/A/a1.tif", "/d/B/b1.tif"];

function experiment(run: Experiment["run"]): Experiment {
  return {
    draft: { conditions: [], folder: "/d", control: null },
    manifestKind: null,
    sheetKind: "quant3d",
    blanksUsed: false,
    counts: { conditions: 2, suggestions: 0 },
    blankAsk: { files: blanks, key: blanks.join("\n"), conditions: [], suggestBlanks: "named like blanks" },
    imagingAsks: { timeLapse: { n: 0, points: 0, byPath: {} }, uncalibrated: { n: 2, z: true, xy: true, paths: bare } },
    settings: { bg_radius_um: 8, min_size_um3: 50 },
    setSetting: vi.fn(),
    checking: false,
    blocked: null,
    run,
    dispatch: vi.fn(),
    duplicateQuestion: { open: false, copies: [], links: [], across: [] },
  } as unknown as Experiment;
}

describe("a folder analysis's blanks answered at Run, on files with no pixel size and settings in µm", () => {
  beforeEach(() => localStorage.clear());

  it("asks the pixel size next, and runs with the blanks left out once that is answered", async () => {
    const run = vi.fn(() => Promise.resolve());
    const ex = experiment(run);
    const { result } = renderHook(() => useRunQuestions(ex), { wrapper });
    act(() => result.current.press());
    expect(result.current.shown).toBe("blanks");
    expect(result.current.of).toEqual({ at: 1, total: 2 });
    act(() => result.current.blanks!.onAnswer("blanks"));
    expect(run).not.toHaveBeenCalled();
    expect(result.current.shown).toBe("calibration");
    await act(async () => result.current.calibration.onPixels());
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledWith(blanks, expect.anything());
  });
});
