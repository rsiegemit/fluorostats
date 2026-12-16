import { render, screen } from "@testing-library/react";
import type { Job } from "@/api/types";
import { PlanLeft } from "./PlanPanel";

const { jobs } = vi.hoisted(() => ({ jobs: { list: [] as Job[] } }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useJobs: () => ({ data: jobs.list }) }));
vi.mock("@/features/jobs/runLabel", () => ({ useRunLabel: () => (job: Job) => ({ title: job.label, detail: "" }) }));
vi.mock("@/features/jobs/useNow", () => ({ useNow: () => 1000 }));

const power = { id: "p1", kind: "power", status: "queued", label: "power", done: 0, total: null } as unknown as Job;
const big = { id: "r1", kind: "quant3d", status: "running", label: "Sample A network", started: 400, done: 6, total: 12 } as unknown as Job;

describe("Plan sample size while its simulation waits for another run (r13 walk-2 M2)", () => {
  it("says which run it waits for, never that it is simulating", () => {
    jobs.list = [big, power];
    render(<PlanLeft plan={{ status: "running", job: power }} target={0.8} />);
    const said = screen.getByRole("status").textContent ?? "";
    expect(said).toMatch(/^Waiting for “Sample A network” to finish/);
    expect(said).toMatch(/the simulation starts then\.$/);
    expect(said).not.toMatch(/Simulating/);
  });

  it("says it is waiting even when the run it waits for is not known yet", () => {
    jobs.list = [power];
    render(<PlanLeft plan={{ status: "running", job: power }} target={0.8} />);
    expect(screen.getByRole("status").textContent).toBe("Waiting for the run going now to finish…");
  });

  it("says it is simulating once it runs", () => {
    jobs.list = [];
    render(<PlanLeft plan={{ status: "running", job: { ...power, status: "running" } }} target={0.8} />);
    expect(screen.getByRole("status").textContent).toMatch(/^Simulating experiments of \d+ to \d+ samples per condition…$/);
  });
});
