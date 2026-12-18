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
  it("holds the whole title, so its button is named by all of it and its line, whatever the stylesheet cuts of it", () => {
    render(<MemoryRouter><RecentRuns jobs={[job]} /></MemoryRouter>);
    const row = screen.getByRole("button", { name: new RegExp(`^${TITLE} 3 stacks · `) });
    // the cut is the stylesheet's, to a width kept to a whole word (`useWordFitWidth`): nothing is cut from the page
    expect(row).toHaveTextContent(`${TITLE}3 stacks · `);
    expect(screen.getByTitle(TITLE)).toBeInTheDocument();
  });

  it("keeps what sets a sweep's runs apart in a box of its own, so it is never what is cut", () => {
    render(<MemoryRouter><RecentRuns jobs={[job]} /></MemoryRouter>);
    expect(screen.getByText("· Surface slices to normalise by 10").className).toMatch(/tail/);
    expect(screen.getByText("Hydrogel permability — Dye penetration").className).toMatch(/head/);
  });
});
