import { render, screen } from "@testing-library/react";
import type { StackHeader } from "@/api/types";
import { RunCost } from "./RunCost";

const { tree, headers } = vi.hoisted(() => ({
  tree: { root: "/d", paths: [] as string[], readable: [] as string[], pending: false },
  headers: new Map<string, StackHeader>(),
}));
vi.mock("@/features/jobs/useTreeStacks", () => ({ useTreeStacks: () => tree }));
vi.mock("@/features/experiment/headers", () => ({ useHeaders: () => headers }));
const estimate = vi.hoisted(() => ({ text: null as string | null }));
vi.mock("@/features/experiment/runEstimate", () => ({ estimateText: () => estimate.text }));

describe("RunCost (r13 ood M6)", () => {
  it("counts the stacks whose header reads, as Experiment does, and the rest as files that cannot be read", () => {
    const paths = ["/d/a.tif", "/d/b.tif", "/d/c.tif", "/d/empty.tif"];
    Object.assign(tree, { paths, readable: paths.slice(0, 3) });
    headers.set("/d/c.tif", { path: "/d/c.tif", state: "unreadable", reason: "not a TIFF", imaging: null });
    headers.set("/d/a.tif", { path: "/d/a.tif", state: "read", reason: "", imaging: null });
    render(<RunCost kind="quant3d" />);
    expect(screen.getAllByText("2 stacks in this dataset (2 more files cannot be read).").length).toBeGreaterThan(0);
  });

  it("puts the time on a line of its own under the count, never cut after it (r13 desktop X11)", () => {
    const paths = ["/d/a.tif", "/d/b.tif"];
    Object.assign(tree, { paths, readable: paths });
    headers.clear();
    estimate.text = "under a minute";
    const { container } = render(<RunCost kind="quant3d" />);
    const line = container.querySelector("[aria-hidden=true]")!;
    expect([...line.children].map((c) => c.textContent)).toEqual(["2 stacks", "under a minute"]);
    estimate.text = null;
  });
});
