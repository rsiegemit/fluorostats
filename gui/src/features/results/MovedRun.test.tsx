import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Job } from "@/api/types";
import { ApiError } from "@/api/client";
import { MovedRun } from "./RunView";

const { api } = vi.hoisted(() => ({ api: { rerunJob: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));
// the folder chooser itself is the library's; here it answers with the folder's new place
vi.mock("./OpenRunFolder", () => ({
  OpenRunFolder: ({ onOpen }: { onOpen: (path: string) => void }) => (
    <button type="button" onClick={() => onOpen("/new place/run 1")}>
      pick
    </button>
  ),
}));

vi.mock("@/features/library/FolderPicker", () => ({
  FolderPicker: ({ mode }: { mode: { onPick: (path: string) => void } }) => (
    <button type="button" onClick={() => mode.onPick("/tmp/y/data")}>
      pick folder
    </button>
  ),
}));

const job = { id: "j1", kind: "depth", status: "succeeded", output_dir: "/runs/run 1" } as Job;

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{`${pathname}${search}`}</p>;
}

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/results?job=j1"]}>
        <Routes>
          <Route path="/results" element={<><MovedRun job={job} /><Where /></>} />
          <Route path="/experiment" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("a run whose results folder was moved (r12 walk-2 M2)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("says so and opens the folder where it is now", async () => {
    show();
    expect(screen.getByRole("alert").textContent).toMatch(/^This run's results folder is gone or was moved/);
    expect(screen.getByText(/run 1 is no longer in “runs”\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Find it…" }));
    await userEvent.click(screen.getByRole("button", { name: "pick" }));
    expect(screen.getByTestId("where").textContent).toBe("/results?path=%2Fnew%20place%2Frun%201");
  });

  it("runs it again from its own settings, or says why it could not", async () => {
    api.rerunJob.mockResolvedValueOnce({ id: "j2" });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(api.rerunJob).toHaveBeenCalledWith("j1", [], {}, undefined, {});
    expect((await screen.findByTestId("where")).textContent).toBe("/experiment?job=j2");
  });

  it("asks where the folder it read is now when that moved too, then runs it from there (r13 walk-2 M1)", async () => {
    api.rerunJob.mockRejectedValueOnce(new ApiError(409, "the 9 stacks this run read in /tmp/x/data are no longer there", [], "inputs_moved", "/tmp/x/data"));
    api.rerunJob.mockResolvedValueOnce({ id: "j3" });
    show();
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect(await screen.findByText("“data” is no longer where the run read it. Choose where it is now to run it again.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\/tmp/);
    await userEvent.click(screen.getByRole("button", { name: "Choose the folder…" }));
    await userEvent.click(screen.getByRole("button", { name: "pick folder" }));
    expect(api.rerunJob).toHaveBeenLastCalledWith("j1", [], {}, "/tmp/y/data", {});
    expect((await screen.findByTestId("where")).textContent).toBe("/experiment?job=j3");
  });

  it("says why a run could not start again", async () => {
    api.rerunJob.mockRejectedValueOnce(new Error("its settings were not kept"));
    show();
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect((await screen.findByText(/^The run did not start again/)).textContent).toBe("The run did not start again: its settings were not kept.");
  });
});
