import { render, screen } from "@testing-library/react";
import type { StackHeader } from "@/api/types";
import { RunCost } from "./RunCost";

const { tree, headers } = vi.hoisted(() => ({
  tree: { root: "/d", paths: [] as string[], readable: [] as string[], pictures: [] as string[], pending: false },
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
    expect(screen.getAllByText("2 stacks in this dataset, counting its first 3 levels of sub-folders (2 more files cannot be read).").length).toBeGreaterThan(0);
  });

  // r31 real-data G-2: two single pictures and two unreadable files were "2 stacks (2 more files cannot be read)" here, "0 stacks" in the fill
  it("counts single pictures only for an analysis of images, as a fill does", () => {
    const paths = ["/d/P/p.png", "/d/Q/p.png", "/d/P/bad.tif", "/d/Q/bad.tif"];
    Object.assign(tree, { paths, readable: paths, pictures: paths.slice(0, 2) });
    headers.clear();
    paths.slice(2).forEach((p) => headers.set(p, { path: p, state: "unreadable", reason: "damaged", imaging: null }));
    const { unmount } = render(<RunCost kind="quant3d" analysis={{ id: "quant3d", planes: "3d" }} />);
    expect(screen.queryAllByText(/ in this dataset/)).toHaveLength(0);
    unmount();
    render(<RunCost kind="coverage" analysis={{ id: "quant2d", planes: "2d" }} />);
    expect(screen.getAllByText("2 images in this dataset, counting its first 3 levels of sub-folders (2 more files cannot be read).").length).toBeGreaterThan(0);
    Object.assign(tree, { pictures: [] });
  });

  // r35 walk-dextran (2): a lone 2D TIFF was a stack here and "1 file that cannot be measured" in the fill
  it("leaves a lone 2D image out of the stacks of a z-stack analysis, as a fill does", () => {
    const paths = ["/d/a.tif", "/d/b.tif", "/d/flat.tif"];
    Object.assign(tree, { paths, readable: paths });
    headers.clear();
    const imaging = (z: number) => ({ shape: [1, z, 8, 8] as [number, number, number, number], voxel_um: [1, 1, 1] as [number, number, number], calibrated: true, channels: [], constant: null });
    paths.forEach((p) => headers.set(p, { path: p, state: "read", reason: "", imaging: imaging(p.endsWith("flat.tif") ? 1 : 9) }));
    render(<RunCost kind="quant3d" analysis={{ id: "quant3d", planes: "3d" }} />);
    expect(screen.getAllByText("2 stacks in this dataset, counting its first 3 levels of sub-folders (1 more file cannot be measured).").length).toBeGreaterThan(0);
  });

  // Regression (r25 N16): 4 files holding 12 series each are 48 stacks, as the Runs list and Experiment count them
  it("counts the images a file holds, not the files", () => {
    const paths = ["/d/a.ome.tif", "/d/b.ome.tif", "/d/c.ome.tif", "/d/d.ome.tif"];
    Object.assign(tree, { paths, readable: paths });
    headers.clear();
    paths.forEach((p) => headers.set(p, { path: p, state: "read", reason: "", imaging: null, series: 12 }));
    render(<RunCost kind="quant3d" />);
    expect(screen.getAllByText("48 stacks in this dataset, counting its first 3 levels of sub-folders.").length).toBeGreaterThan(0);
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
