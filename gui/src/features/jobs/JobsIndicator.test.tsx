import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import type { Job } from "@/api/types";
import { JobsIndicator, RunsPill, moreText } from "./JobsIndicator";

const done = { id: "j1", kind: "domains", status: "succeeded", label: "Run", created: "2026-12-09T06:00:00", started: "2026-12-09T06:00:01", finished: "2026-12-09T06:01:00", total: 3, done: 3 } as unknown as Job;
vi.mock("@/api/hooks", () => ({ useJobs: () => ({ data: [done], isPending: false, isError: false }), useAnalyses: () => ({ data: [] }), useCommands: () => ({ data: [] }) }));
vi.mock("./useJobStream", () => ({ useLiveJobs: () => {} }));
vi.mock("./useFinishToasts", () => ({ useFinishToasts: () => ({ toasts: [], dismiss: () => {} }) }));
vi.mock("./JobsList", () => ({ JobsList: () => null }));

describe("the jobs pill", () => {
  it("says a run waiting behind the lead as waiting, never as one more running", () => {
    expect(moreText([done], [done])).toBe("· 1 waiting");
    expect(moreText([done, done], [])).toBe("and 1 more");
    expect(moreText([done, done], [done, done])).toBe("and 1 more · 2 waiting");
    expect(moreText([], [done, done])).toBe("· 1 waiting");
    expect(moreText([done], [])).toBe("");
  });

  it("says Finished with a check when nothing runs, not a full ring that reads as loading", () => {
    render(<RunsPill running={[]} queued={[]} now={0} open={false} onToggle={() => {}} />);
    const pill = screen.getByRole("button", { name: "Runs: Finished" });
    expect(pill).toHaveTextContent("Finished");
    expect(pill.querySelector("svg.lucide-check")).not.toBeNull();
    expect(pill.querySelector("circle")).toBeNull();
  });

  it("says how the last run ended once nothing runs: failed, stopped or interrupted, and how far it got", () => {
    const ended = (status: string, finished = 3) => ({ ...done, status, done: finished, total: 5 }) as unknown as Job;
    const pill = (last: Job) => {
      const { unmount } = render(<RunsPill running={[]} queued={[]} last={last} now={0} open={false} onToggle={() => {}} />);
      const el = screen.getByRole("button");
      const out = { text: el.textContent, check: el.querySelector("svg.lucide-check") !== null };
      unmount();
      return out;
    };
    expect(pill(ended("succeeded", 5))).toEqual({ text: "Runs: Finished", check: true });
    expect(pill(ended("failed", 0))).toEqual({ text: "Runs: Failed", check: false });
    expect(pill(ended("failed"))).toEqual({ text: "Runs: Failed3 of 5 stacks", check: false });
    expect(pill(ended("cancelled"))).toEqual({ text: "Runs: Stopped3 of 5 stacks", check: false });
    expect(pill(ended("interrupted"))).toEqual({ text: "Runs: Interrupted3 of 5 stacks", check: false });
  });

  it("opens the list from the quiet button, which stays to take focus back", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <JobsIndicator />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Runs" }));
    expect(screen.getByRole("button", { name: "Runs" })).toHaveAttribute("aria-expanded", "true");
  });
});
