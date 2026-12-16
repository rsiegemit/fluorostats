import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Run } from "@/api/types";
import { ExtraFieldsNotice, FailuresNotice } from "./FailuresNotice";

const { api, jobs } = vi.hoisted(() => ({
  api: { rerunJob: vi.fn() },
  jobs: { data: [] as { id: string; output_dir: string }[] },
}));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));
vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useJobs: () => jobs,
  useTable: () => ({ data: { columns: ["file", "condition", "stack", "error"], rows: [["sample 2.tif", "B", "B2", "near-surface reference is 0"]], truncated: false }, isError: false }),
}));
vi.mock("./hooks", () => ({ useSummarySpec: () => ({ failures: "failures.csv" }) }));

const run = { path: "/runs/exp", tool: "depth", config: {}, files: [{ name: "failures.csv", path: "/runs/exp/failures.csv", kind: "table", size: 1 }] } as unknown as Run;

function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/results"]}>
        <Routes>
          <Route path="/results" element={<FailuresNotice run={run} tool="depth" />} />
          <Route path="/experiment" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("a run that skipped a stack", () => {
  beforeEach(() => vi.clearAllMocks());

  it("names it by condition and file, and leaves it out of a new run with the same settings", async () => {
    jobs.data = [{ id: "j1", output_dir: "/runs/exp" }];
    api.rerunJob.mockResolvedValue({ id: "j2" });
    show();
    expect(screen.getByRole("list", { name: "Files not measured" }).textContent).toContain("B/sample 2.tif");
    await userEvent.click(screen.getByRole("button", { name: "Leave it out and run again" }));
    expect(api.rerunJob).toHaveBeenCalledWith("j1", [{ condition: "B", file: "sample 2.tif" }], {}, undefined, {});
    expect((await screen.findByTestId("where")).textContent).toBe("?job=j2");
  });

  it("says so when the new run does not start, and offers nothing it cannot do for a folder this app did not run", async () => {
    jobs.data = [{ id: "j1", output_dir: "/runs/exp" }];
    api.rerunJob.mockRejectedValue(new Error("this run's settings were not kept, so it cannot be run again"));
    show();
    await userEvent.click(screen.getByRole("button", { name: "Leave it out and run again" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The run did not start again: this run's settings were not kept, so it cannot be run again.");
    jobs.data = [];
    show();
    expect(screen.getAllByRole("list", { name: "Files not measured" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Leave it out and run again" })).toHaveLength(1); // only the first, of the run this app ran
  });
});

describe("an extra field the run could not measure (corr M4)", () => {
  it("is said on the board from the run record, the run complete without it", () => {
    const aux = { ...run, config: { extra_fields_not_measured: [{ condition: "Day 5", stack: "Day 5 (1)", error: "no channel name identifies the dye" }] } } as unknown as Run;
    render(<ExtraFieldsNotice run={aux} />);
    expect(screen.getByText(/1 extra field could not be measured/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Extra fields the run could not measure" })).toHaveTextContent("Day 5/Day 5 (1)");
  });

  it("says nothing when every extra field was measured", () => {
    const { container } = render(<ExtraFieldsNotice run={run} />);
    expect(container).toBeEmptyDOMElement();
  });
});
