// A run's record opened as an experiment (a ?manifest= link, a file dropped) opens its results instead.
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { ExperimentSetup } from "./useExperimentSetup";

const { loadManifest } = vi.hoisted(() => ({ loadManifest: vi.fn() }));
vi.mock("@/api/client", () => ({ api: { loadManifest } }));

import { useOpenManifest } from "./useSetupSources";

it("opens the results of a run's record, never asking which analysis it is for", async () => {
  const setKindChoice = vi.fn();
  const setup = { setLoading: vi.fn(), setStartError: vi.fn(), setKindChoice } as unknown as ExperimentSetup;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/experiment"]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => ({ open: useOpenManifest(setup).open, where: useLocation() }), { wrapper });
  await act(() => result.current.open("/runs/stats 1/run_config.json"));
  expect(result.current.where.pathname).toBe("/results");
  expect(new URLSearchParams(result.current.where.search).get("path")).toBe("/runs/stats 1");
  expect(loadManifest).not.toHaveBeenCalled();
  expect(setKindChoice).not.toHaveBeenCalled();
});
