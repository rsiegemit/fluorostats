import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Job } from "@/api/types";
import { StoppedPanel } from "./JobPanels";

const { api } = vi.hoisted(() => ({ api: { rerunJob: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));
vi.mock("@/features/jobs/useJobStream", () => ({ useJobStream: () => ({ log: "", job: null }) }));

const job = (status: Job["status"]) => ({ id: "j1", kind: "quant3d", status, done: 3, total: 8, output_dir: "/runs/run 1", error: null }) as unknown as Job;

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{`${pathname}${search}`}</p>;
}

const show = (status: Job["status"]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/results?job=j1"]}>
        <Routes>
          <Route path="/results" element={<StoppedPanel job={job(status)} />} />
          <Route path="/experiment" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("a run the app closed on", () => {
  beforeEach(() => vi.clearAllMocks());

  it("says the app closed, how far it got, and runs it again", async () => {
    api.rerunJob.mockResolvedValueOnce({ id: "j2" });
    show("interrupted");
    expect(screen.getByText(/FluoroStats closed during the run/)).toBeInTheDocument();
    expect(screen.getByText("Stopped after 3 of 8 stacks; no tables were written.")).toBeInTheDocument();
    expect(screen.getByText(/you did not stop it/)).toBeInTheDocument();
    expect(screen.queryByText(/You stopped this run/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(api.rerunJob).toHaveBeenCalledWith("j1", [], {}, undefined, {});
    expect(screen.getByTestId("where").textContent).toMatch(/^\/experiment\?.*j2/);
  });

  it("keeps the user's own stop as theirs, with no Run again", () => {
    show("cancelled");
    expect(screen.getByText(/The run was stopped/)).toBeInTheDocument();
    expect(screen.getByText(/You stopped this run/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run again" })).toBeNull();
  });
});
