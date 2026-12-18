// Choosing an analysis that does the other with blanks fills the unchanged conditions again, and Run waits ("updating").
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode, SetStateAction } from "react";
import { vi } from "vitest";
import type { Analysis } from "@/api/types";
import type { ExperimentSetup } from "./useExperimentSetup";

const { fillFromFolder } = vi.hoisted(() => ({ fillFromFolder: vi.fn() }));
vi.mock("./fillFromFolder", () => ({ fillFromFolder }));

import { useFillFromFolder } from "./useSetupSources";
import type { Draft } from "./draft";

const filled = (name: string, folder = "/d"): { draft: Draft; notes: string[] } => ({ draft: { conditions: [{ id: name, name, color: 0, blanks: [], stacks: [] }], folder, control: null }, notes: [] });

function harness(initial: boolean, setTitleEdit: (v: string | null) => void = () => {}, setOverrides: ExperimentSetup["setOverrides"] = () => {}) {
  let draft: Draft = { conditions: [], folder: null, control: null };
  const setup = () =>
    ({
      draft,
      dispatch: (a: { type: string; draft: Draft }) => {
        draft = a.draft;
      },
      setExtras: () => {},
      setNotes: () => {},
      setInputDir: () => {},
      setStarted: () => {},
      setLoading: () => {},
      setStartError: () => {},
      setTitleEdit,
      setOverrides,
    }) as unknown as ExperimentSetup;
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
  return renderHook(({ uses }) => useFillFromFolder(setup(), uses), { initialProps: { uses: initial }, wrapper });
}

const client = new QueryClient();

describe("filling again for another analysis", () => {
  it("is updating until the conditions are filled for the analysis now chosen", async () => {
    fillFromFolder.mockResolvedValueOnce(filled("with blanks")).mockResolvedValueOnce(filled("without blanks"));
    const hook = harness(true);
    await act(() => hook.result.current.fill("/d"));
    hook.rerender({ uses: true });
    expect(hook.result.current.updating).toBe(false);
    hook.rerender({ uses: false });
    expect(hook.result.current.updating).toBe(true);
    await waitFor(() => expect(fillFromFolder).toHaveBeenLastCalledWith("/d", "auto", false, false, []));
    hook.rerender({ uses: false });
    await waitFor(() => expect(hook.result.current.updating).toBe(false));
  });
});

// filled under 3D network, the analysis changed to Dye penetration in Explore and Experiment opened again: the
// blanks stayed out with no question, as the view that remembered the fill had gone
describe("filling again after leaving Experiment to change the analysis", () => {
  it("fills the unchanged conditions again for the analysis chosen meanwhile", async () => {
    fillFromFolder.mockReset().mockResolvedValueOnce(filled("without blanks")).mockResolvedValueOnce(filled("with blanks"));
    let draft: Draft = { conditions: [], folder: null, control: null };
    const none = () => {};
    const setup = () => ({ draft, dispatch: (a: { draft: Draft }) => (draft = a.draft), setExtras: none, setNotes: none, setInputDir: none, setStarted: none, setLoading: none, setStartError: none, setTitleEdit: none, setOverrides: none }) as unknown as ExperimentSetup;
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    const first = renderHook(({ uses }) => useFillFromFolder(setup(), uses), { initialProps: { uses: false }, wrapper });
    await act(() => first.result.current.fill("/d"));
    first.unmount();
    const again = renderHook(({ uses }) => useFillFromFolder(setup(), uses), { initialProps: { uses: true }, wrapper });
    expect(again.result.current.updating).toBe(true);
    await waitFor(() => expect(fillFromFolder).toHaveBeenLastCalledWith("/d", "auto", true, false, []));
    await waitFor(() => expect(draft.conditions[0]!.name).toBe("with blanks"));
  });
});

describe("a run name typed for another dataset (r13 walk-3 L-c)", () => {
  it("is dropped when the experiment is filled from another folder, kept for a first fill or the same folder", async () => {
    const setTitleEdit = vi.fn();
    fillFromFolder.mockResolvedValueOnce(filled("A", "/one")).mockResolvedValueOnce(filled("A", "/one")).mockResolvedValueOnce(filled("B", "/two"));
    const hook = harness(true, setTitleEdit);
    await act(() => hook.result.current.fill("/one"));
    hook.rerender({ uses: true });
    await act(() => hook.result.current.fill("/one"));
    hook.rerender({ uses: true });
    expect(setTitleEdit).not.toHaveBeenCalled();
    await act(() => hook.result.current.fill("/two"));
    expect(setTitleEdit).toHaveBeenCalledWith(null);
  });
});

describe("a run name typed while the fill lands", () => {
  it("is kept: only a name typed before the fill began is dropped for another folder's stacks", async () => {
    const setTitleEdit = vi.fn();
    let draft: Draft = { conditions: [], folder: null, control: null };
    let titleEdit: string | null = "For one";
    const none = () => {};
    const setup = () => ({ draft, titleEdit, dispatch: (a: { draft: Draft }) => (draft = a.draft), setExtras: none, setNotes: none, setInputDir: none, setStarted: none, setLoading: none, setStartError: none, setTitleEdit, setOverrides: none }) as unknown as ExperimentSetup;
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    let land: (v: ReturnType<typeof filled>) => void = () => {};
    fillFromFolder.mockReset().mockResolvedValueOnce(filled("A", "/one")).mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    const hook = renderHook(() => useFillFromFolder(setup(), true), { wrapper });
    await act(() => hook.result.current.fill("/one"));
    hook.rerender();
    let filling: Promise<void> = Promise.resolve();
    act(() => {
      filling = hook.result.current.fill("/two");
    });
    // typed while /two is read
    titleEdit = "Typed meanwhile";
    hook.rerender();
    await act(async () => {
      land(filled("B", "/two"));
      await filling;
    });
    expect(setTitleEdit).not.toHaveBeenCalled();
  });
});

describe("a pixel size or z-step given for another dataset (r38 newlab NL-W)", () => {
  it("is dropped, with no other setting, when the experiment is filled from another folder, kept for the same folder", async () => {
    let overrides: ExperimentSetup["overrides"] = { quant3d: { pixel_size_um: "0.5", z_step_um: "2", sigma: 1 }, depth: { pixel_size_um: "0.5" } };
    const setOverrides = vi.fn((next: SetStateAction<ExperimentSetup["overrides"]>) => {
      overrides = typeof next === "function" ? next(overrides) : next;
    });
    fillFromFolder.mockResolvedValueOnce(filled("A", "/one")).mockResolvedValueOnce(filled("A", "/one")).mockResolvedValueOnce(filled("B", "/two"));
    const hook = harness(true, () => {}, setOverrides);
    await act(() => hook.result.current.fill("/one"));
    hook.rerender({ uses: true });
    await act(() => hook.result.current.fill("/one"));
    hook.rerender({ uses: true });
    expect(setOverrides).not.toHaveBeenCalled();
    await act(() => hook.result.current.fill("/two"));
    expect(overrides).toEqual({ quant3d: { sigma: 1 }, depth: {} });
  });
});

describe("a folder of single pictures (r15 hardcoded G2)", () => {
  it("opens the general analysis of 2D images, says why, and is not filled again for it", async () => {
    // the analysis chosen is the one rendered next, as the experiment's state does
    let images = false;
    const setAnalysisId = vi.fn(() => {
      images = true;
    });
    const setNotes = vi.fn();
    let draft: Draft = { conditions: [], folder: null, control: null };
    const none = () => {};
    const setup = () =>
      ({
        draft,
        dispatch: (a: { draft: Draft }) => {
          draft = a.draft;
        },
        setExtras: none,
        setInputDir: none,
        setStarted: none,
        setLoading: none,
        setStartError: none,
        setTitleEdit: none,
        setNotes,
        setAnalysisId,
      }) as unknown as ExperimentSetup;
    const twoD = { id: "quant2d", title: "2D coverage" } as Analysis;
    fillFromFolder.mockReset().mockResolvedValueOnce({ ...filled("Low", "/d/Pictures"), pictures: true });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
    const hook = renderHook(() => useFillFromFolder(setup(), true, images, twoD), { wrapper });
    await act(() => hook.result.current.fill("/d/Pictures"));
    expect(setAnalysisId).toHaveBeenCalledWith("quant2d");
    expect(setNotes).toHaveBeenCalledWith(["Pictures holds single pictures, no z-stack: they are measured with 2D coverage."]);
    hook.rerender();
    expect(hook.result.current.updating).toBe(false);
    expect(fillFromFolder).toHaveBeenCalledTimes(1);
  });
});
