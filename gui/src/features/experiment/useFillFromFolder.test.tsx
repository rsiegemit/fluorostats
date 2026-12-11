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

const filled = (name: string): { draft: Draft; notes: string[] } => ({ draft: { conditions: [{ id: name, name, color: 0, blanks: [], stacks: [] }], folder: "/d", control: null }, notes: [] });

function harness(initial: boolean) {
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
    await waitFor(() => expect(fillFromFolder).toHaveBeenLastCalledWith("/d", "auto", false, false));
    hook.rerender({ uses: false });
    await waitFor(() => expect(hook.result.current.updating).toBe(false));
  });
});
