import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Job } from "@/api/types";
import { RecentRuns } from "./RecentRuns";

// the label of a job is what its test says: a title with what sets a sweep's runs apart after its last " · "
vi.mock("@/features/jobs/runLabel", async (original) => ({
  ...(await original<typeof import("@/features/jobs/runLabel")>()),
  useRunLabel: () => (job: Job) => ({ title: job.label ?? "", detail: "3 stacks" }),
}));

const TITLE = "Hydrogel permability — Dye penetration · Surface slices to normalise by 10";
const job = { id: "j1", kind: "depth", status: "succeeded", label: TITLE, source: "/data/Hydrogel", created: 1_600_000_000, started: 1_600_000_000 } as unknown as Job;

describe("a run's row on the home screen (design r6 R6-3)", () => {
  it("is named by the whole title and its line, whatever the row cuts of it", () => {
    render(<MemoryRouter><RecentRuns jobs={[job]} /></MemoryRouter>);
    const row = screen.getByRole("button", { name: new RegExp(`^${TITLE}\\. 3 stacks · `) });
    // before the row has been laid out the run's name is cut at a whole word by characters; what sets the sweep apart is whole
    expect(row).toHaveTextContent("Hydrogel permability… · Surface slices to normalise by 10");
    expect(screen.getByTitle(TITLE)).toBeInTheDocument();
  });

  it("is not cut where there is nothing to keep beside it: the stylesheet's ellipsis does it by the width", () => {
    render(<MemoryRouter><RecentRuns jobs={[{ ...job, label: "Hydrogel permability — Dye penetration at the surface" }]} /></MemoryRouter>);
    expect(screen.getByRole("button")).toHaveTextContent("Hydrogel permability — Dye penetration at the surface3 stacks");
  });
});
