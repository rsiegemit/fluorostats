import { render, screen } from "@testing-library/react";
import type { StackHeader } from "@/api/types";
import { RunCost } from "./RunCost";

const { tree, headers } = vi.hoisted(() => ({
  tree: { root: "/d", paths: [] as string[], readable: [] as string[], pending: false },
  headers: new Map<string, StackHeader>(),
}));
vi.mock("@/features/jobs/useTreeStacks", () => ({ useTreeStacks: () => tree }));
vi.mock("@/features/experiment/headers", () => ({ useHeaders: () => headers }));
vi.mock("@/features/experiment/runEstimate", () => ({ estimateText: () => null }));

describe("RunCost (r13 ood M6)", () => {
  it("counts the stacks whose header reads, as Experiment does, and the rest as files that cannot be read", () => {
    const paths = ["/d/a.tif", "/d/b.tif", "/d/c.tif", "/d/empty.tif"];
    Object.assign(tree, { paths, readable: paths.slice(0, 3) });
    headers.set("/d/c.tif", { path: "/d/c.tif", state: "unreadable", reason: "not a TIFF", imaging: null });
    headers.set("/d/a.tif", { path: "/d/a.tif", state: "read", reason: "", imaging: null });
    render(<RunCost kind="quant3d" />);
    expect(screen.getAllByText("2 stacks in this dataset (2 more files cannot be read).").length).toBeGreaterThan(0);
  });
});
