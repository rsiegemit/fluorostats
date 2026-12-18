import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Job } from "@/api/types";
import { host } from "@/lib/host";
import { finishBody, useFinishToasts } from "./useFinishToasts";

vi.mock("./runLabel", () => ({ useRunLabel: () => (job: Job) => ({ title: job.label, detail: "" }) }));
vi.mock("@/lib/host", () => ({ host: { runFinished: vi.fn() } }));

const job = (status: string, extra: Partial<Job> = {}) => ({ id: "j1", kind: "domains", status, label: "Gel dextran", total: 3, done: 3, ...extra }) as unknown as Job;

describe("a run that ends", () => {
  it("is told to the host, which says so outside the window, even while its results are on screen", () => {
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/results?job=j1"]}>{children}</MemoryRouter>;
    const { rerender, result } = renderHook(({ jobs }) => useFinishToasts(jobs), { wrapper, initialProps: { jobs: [job("running")] } });
    rerender({ jobs: [job("succeeded")] });
    expect(host.runFinished).toHaveBeenCalledWith("j1", "Gel dextran finished", "Open FluoroStats to see its results.");
    // on screen: the page says so itself, no toast
    expect(result.current.toasts).toEqual([]);
  });

  it("offers no notice for a run that is opened after it ended", () => {
    const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/"]}>{children}</MemoryRouter>;
    const { rerender, result } = renderHook(({ jobs }) => ({ ...useFinishToasts(jobs), navigate: useNavigate() }), { wrapper, initialProps: { jobs: [job("running")] } });
    rerender({ jobs: [job("succeeded")] });
    expect(result.current.toasts.map((t) => t.job.id)).toEqual(["j1"]);
    act(() => result.current.navigate("/results?job=j1"));
    expect(result.current.toasts).toEqual([]);
  });

  // a finished repeat raised "Run finished · Open results" while the Sweep tab that shows it was on screen
  // a sweep names the folder of the run it repeats (`sweep.parent`), and the run on screen is named by its job or by its folder
  it("offers no notice for a repeat of the run on screen while its Sweep tab is open, and does when another tab is", () => {
    const parent = job("succeeded", { id: "j1", output_dir: "/runs/a" } as Partial<Job>);
    const repeat = (status: string) => job(status, { id: "j2", output_dir: "/runs/a-1.2", sweep: { setting: "threshold_scale", value: 1.2, parent: "/runs/a" } } as Partial<Job>);
    const other = job("succeeded", { id: "j9", output_dir: "/runs/z" } as Partial<Job>);
    const told = (url: string, jobs: Job[]) => {
      const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;
      const { rerender, result } = renderHook(({ jobs: now }) => useFinishToasts(now), { wrapper, initialProps: { jobs: [...jobs, repeat("running")] } });
      rerender({ jobs: [...jobs, repeat("succeeded")] });
      return result.current.toasts.map((t) => t.job.id);
    };
    expect(told("/results?job=j1&tab=sweep", [parent])).toEqual([]);
    // the run opened from disk is named by its folder, not by a job
    expect(told("/results?path=%2Fruns%2Fa&tab=sweep", [parent])).toEqual([]);
    // another tab of it, or another run's Sweep tab, still tells
    expect(told("/results?job=j1&tab=record", [parent])).toEqual(["j2"]);
    expect(told("/results?job=j9&tab=sweep", [parent, other])).toEqual(["j2"]);
    // one of the repeats on screen is the same sweep
    expect(told("/results?path=%2Fruns%2Fa-1.2&tab=sweep", [parent])).toEqual([]);
  });

  it("says why it failed, or where to look", () => {
    expect(finishBody(job("failed", { error: "No stacks could be read." }))).toBe("No stacks could be read.");
    expect(finishBody(job("cancelled"))).toBe("Open FluoroStats to see what it wrote.");
  });
});
