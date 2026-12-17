import { TEST_CATALOG } from "@/test/catalog";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Run } from "@/api/types";
import { ScoreRun, splitsObjects, truthStart } from "./ScoreRun";

const { api, jobs } = vi.hoisted(() => ({
  api: { rerunJob: vi.fn() },
  jobs: { data: [] as { id: string; output_dir: string }[] },
}));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useAnalyses: () => ({ data: TEST_CATALOG }), useJobs: () => jobs, useRoots: () => ({ data: { roots: ["/data"] } }) }));

describe("where the ground-truth chooser opens", () => {
  it("beside the data folder, so a truth folder beside it and the data folder both show; in it when nothing above can be browsed", () => {
    expect(truthStart("/data/cells2d", ["/data"])).toBe("/data");
    expect(truthStart("/data/set/cells2d", ["/data"])).toBe("/data/set");
    expect(truthStart("/data", ["/data"])).toBe("/data");
    expect(truthStart("/elsewhere/BBBC", ["/data"])).toBe("/elsewhere/BBBC");
    expect(truthStart("C:\\data\\set\\cells", ["C:\\data"])).toBe("C:\\data\\set");
    expect(truthStart(null, ["/data"])).toBeUndefined();
  });
});

function Where() {
  return <p data-testid="where">{useLocation().search}</p>;
}

const at = (tool: string, url: string, config: Record<string, unknown> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/results" element={<ScoreRun run={{ tool, config } as unknown as Run} path="/runs/a" />} />
          <Route path="/experiment" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeAll(() => {
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
});

describe("Score against ground truth on a run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobs.data = [];
  });

  it("says an analysis that saves no label images cannot be scored, never to turn on a setting it lacks", () => {
    at("domains", "/results?score=1");
    expect(screen.getByText("Scoring is not available for this analysis.")).toBeInTheDocument();
    expect(screen.getByText(/Only “3D network and coverage” and “2D coverage” save their objects that way/)).toBeInTheDocument();
  });

  it("shows nothing on such a run unless scoring was asked for", () => {
    const { container } = at("depth", "/results");
    expect(container).toBeEmptyDOMElement();
  });

  it("offers to run a 2D or 3D run that saved none again, saving its objects, and shows it running", async () => {
    jobs.data = [{ id: "j1", output_dir: "/runs/a" }];
    api.rerunJob.mockResolvedValue({ id: "j2" });
    at("quant3d", "/results?score=1");
    expect(screen.getByText("This run did not save its objects.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run again, saving the objects" }));
    expect(api.rerunJob).toHaveBeenCalledWith("j1", [], { save_labels: true }, undefined, {});
    expect((await screen.findByTestId("where")).textContent).toBe("?job=j2");
  });

  it("says why when the run cannot start again", async () => {
    jobs.data = [{ id: "j1", output_dir: "/runs/a" }];
    api.rerunJob.mockRejectedValue(new Error("this run's settings were not kept, so it cannot be run again"));
    at("quant2d", "/results?score=1");
    await userEvent.click(screen.getByRole("button", { name: "Run again, saving the objects" }));
    expect((await screen.findByRole("alert")).textContent).toContain("this run's settings were not kept");
  });

  it("offers no rerun for a folder this app did not run", () => {
    at("quant2d", "/results?score=1");
    expect(screen.queryByRole("button", { name: "Run again, saving the objects" })).toBeNull();
  });

  it("offers scoring on a run that split touching objects (a dense-nuclei run), though it saved no label images", async () => {
    at("quant3d", "/results", { split_seeds: "log", split_min_distance_um: 0 });
    expect(screen.getByText(/Score how well this run split its objects/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Score against ground truth…" }));
    expect(screen.getByText("This run did not save its objects.")).toBeInTheDocument();
  });

  it("knows a split from its distance or its seeds", () => {
    expect(splitsObjects({ split_min_distance_um: 2 })).toBe(true);
    expect(splitsObjects({ split_seeds: "hmax" })).toBe(true);
    expect(splitsObjects({ split_seeds: "distance", split_min_distance_um: 0 })).toBe(false);
    expect(splitsObjects({})).toBe(false);
  });
});
