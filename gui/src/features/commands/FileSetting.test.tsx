import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Job, Param } from "@/api/types";
import { FileSetting } from "./FileSetting";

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
  api.analyses.mockResolvedValue([]);
  api.commands.mockResolvedValue([]);
});
afterEach(() => vi.clearAllMocks());

describe("FileSetting", () => {
  it("offers the app's own finished runs that saved labels, except the one being scored", async () => {
    const onChange = vi.fn();
    wrap(<FileSetting param={AGAINST} folder value={undefined} onChange={onChange} start="/data" exclude="/work/jobs/a/output" />);
    const select = await screen.findByRole("combobox", { name: "Or one of your runs" });
    await screen.findByRole("option", { name: /Nuclei watershed/ });
    const names = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(names.some((n) => n.startsWith("Nuclei watershed"))).toBe(true);
    expect(names.some((n) => /Nuclei CC|No labels|Failed/.test(n))).toBe(false);
    fireEvent.change(select, { target: { value: "/work/jobs/b/output" } });
    expect(onChange).toHaveBeenCalledWith("/work/jobs/b/output");
  });

  it("names a chosen run by its title, not its output folder", async () => {
    wrap(<FileSetting param={AGAINST} folder value="/work/jobs/b/output" onChange={() => {}} start="/data" />);
    expect(await screen.findByTitle("/work/jobs/b/output")).toHaveTextContent("Nuclei watershed");
  });
});
