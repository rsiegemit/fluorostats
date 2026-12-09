import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import type { Job } from "@/api/types";
import { JobsIndicator } from "./JobsIndicator";

const done = { id: "j1", kind: "domains", status: "succeeded", label: "Run", created: "2026-12-09T06:00:00", started: "2026-12-09T06:00:01", finished: "2026-12-09T06:01:00", total: 3, done: 3 } as unknown as Job;
vi.mock("@/api/hooks", () => ({ useJobs: () => ({ data: [done], isPending: false, isError: false }), useAnalyses: () => ({ data: [] }), useCommands: () => ({ data: [] }) }));
vi.mock("./useJobStream", () => ({ useLiveJobs: () => {} }));
vi.mock("./useFinishToasts", () => ({ useFinishToasts: () => ({ toasts: [], dismiss: () => {} }) }));
vi.mock("./JobsList", () => ({ JobsList: () => null }));

describe("the jobs pill", () => {
  it("says Finished with a check when nothing runs, not a full ring that reads as loading", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <JobsIndicator />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Runs" }));
    const pill = screen.getByRole("button", { name: "Runs: Finished" });
    expect(pill).toHaveTextContent("Finished");
    expect(pill.querySelector("svg.lucide-check")).not.toBeNull();
    expect(pill.querySelector("circle")).toBeNull();
  });
});
