// Choosing an analysis that does the other with blanks fills the unchanged conditions again, and Run waits ("updating").
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { Draft } from "./model";
import type { ExperimentSetup } from "./useExperimentSetup";

const { fillFromFolder } = vi.hoisted(() => ({ fillFromFolder: vi.fn() }));
vi.mock("./fillFromFolder", () => ({ fillFromFolder }));

import { useFillFromFolder } from "./useSetupSources";

const filled = (name: string, folder = "/d"): { draft: Draft; notes: string[] } => ({ draft: { conditions: [{ id: name, name, color: 0, blanks: [], stacks: [] }], folder, control: null }, notes: [] });

function harness(initial: boolean, setTitleEdit: (v: string | null) => void = () => {}) {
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
    }) as unknown as ExperimentSetup;
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
  return renderHook(({ uses }) => useFillFromFolder(setup(), uses), { initialProps: { uses: initial }, wrapper });
}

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
