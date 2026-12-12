import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Job, Param } from "@/api/types";
import { FileSetting } from "./FileSetting";
import { CATALOG } from "@/test/catalog";

const { api } = vi.hoisted(() => ({ api: { jobs: vi.fn(), roots: vi.fn(), files: vi.fn(), analyses: vi.fn(), commands: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const job = (id: string, label: string, extra: Partial<Job> = {}): Job => ({
  id,
  kind: "quant2d",
  label,
  status: "succeeded",
  created: 1,
  started: 1,
  finished: 2,
  returncode: 0,
  output_dir: `/work/jobs/${id}/output`,
  total: 12,
  done: 12,
  error: null,
  labels: true,
  ...extra,
});

const AGAINST = { name: "against", label: "Compare with another segmentation", help: "", kind: "folder" } as unknown as Param;

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  api.jobs.mockResolvedValue([
    job("a", "Nuclei CC"),
    job("b", "Nuclei watershed"),
    job("c", "No labels", { labels: false }),
    job("d", "Failed", { status: "failed" }),
  ]);
  api.roots.mockResolvedValue({ roots: ["/data"], workdir: "/work" });
  api.analyses.mockResolvedValue(CATALOG);
  api.commands.mockResolvedValue([]);
});
afterEach(() => vi.clearAllMocks());

describe("FileSetting", () => {
  it("offers the app's own finished runs, those on the same images first; one without labels is listed, not chosen", async () => {
    const onChange = vi.fn();
    api.jobs.mockResolvedValue([
      job("a", "Nuclei CC", { source: "/data/img" }),
      job("b", "Nuclei watershed", { source: "/data/other" }),
      job("e", "Nuclei Otsu", { source: "/data/img", created: 3 }),
      job("c", "No labels", { labels: false, source: "/data/img" }),
      job("d", "Failed", { status: "failed" }),
    ]);
    wrap(<FileSetting param={AGAINST} folder value={undefined} onChange={onChange} start="/data" exclude="/work/jobs/a/output" />);
    const select = await screen.findByRole("combobox", { name: "Or one of your runs" });
    await screen.findByRole("option", { name: /Nuclei watershed/ });
    const same = screen.getByRole("group", { name: "On the same images" });
    expect(same.textContent).toMatch(/^Nuclei Otsu.*No labels.*saved no label images$/);
    expect(screen.getByRole("option", { name: /No labels/ })).toBeDisabled();
    expect(screen.getByRole("group", { name: "On other images" }).textContent).toMatch(/^Nuclei watershed/);
    const names = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(names.some((n) => /Nuclei CC|Failed/.test(n))).toBe(false);
    fireEvent.change(select, { target: { value: "/work/jobs/b/output" } });
    expect(onChange).toHaveBeenCalledWith("/work/jobs/b/output");
  });

  it("says why no run can be chosen yet", async () => {
    api.jobs.mockResolvedValue([job("c", "No labels", { labels: false })]);
    wrap(<FileSetting param={AGAINST} folder value={undefined} onChange={() => {}} start="/data" />);
    expect(await screen.findByText(/None of these runs saved its objects as label images/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Or one of your runs" })).toBeDisabled();
  });

  it("says how to make a run to compare with when there is none", async () => {
    api.jobs.mockResolvedValue([]);
    wrap(<FileSetting param={AGAINST} folder value={undefined} onChange={() => {}} start="/data" />);
    expect(await screen.findByText(/No other run of these images saved its objects as label images yet/)).toBeInTheDocument();
  });

  it("names its button by the word it shows and the setting it chooses, so a dialog's other Choose… is not the same button", async () => {
    const truth = { name: "truth", label: "Ground truth", help: "", kind: "file" } as unknown as Param;
    const { unmount } = wrap(<FileSetting param={truth} value={undefined} onChange={() => {}} start="/data" />);
    expect(await screen.findByRole("button", { name: "Choose… Ground truth" })).toHaveTextContent(/^Choose…$/);
    unmount();
    wrap(<FileSetting param={truth} value="/data/truth.tif" onChange={() => {}} start="/data" />);
    expect(await screen.findByRole("button", { name: "Change… Ground truth" })).toHaveTextContent(/^Change…$/);
  });

  it("names a chosen run by its title, not its output folder", async () => {
    wrap(<FileSetting param={AGAINST} folder value="/work/jobs/b/output" onChange={() => {}} start="/data" />);
    expect(await screen.findByTitle("/work/jobs/b/output")).toHaveTextContent("Nuclei watershed");
  });
});
