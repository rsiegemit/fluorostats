import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Run, Table } from "@/api/types";
import { TEST_CATALOG } from "@/test/catalog";
import { readRecord } from "@/lib/record";
import { RecordTab } from "./RecordTab";

const TABLES: Record<string, Table> = {};
// the served catalog keeps the measures an analysis tests and each channel setting's kind, which the test catalog leaves out
const CATALOG = TEST_CATALOG.map((a) => ({ ...a, tested_metrics: a.tested_metrics ?? [], params: a.params.map((p) => (p.name === "channel" ? { ...p, kind: "channel" } : p)) }));

vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useAnalyses: () => ({ data: CATALOG, isPending: false }),
  useCommandCatalog: () => ({ data: [], isPending: false }),
  useJobs: () => ({ data: [], isPending: false }),
  useRun: () => ({ data: undefined, isPending: false }),
  useTable: (path: string | null) => ({ data: path ? TABLES[path] : undefined, isPending: false, isError: false, error: null }),
}));

const stacks = (folder: string) => [1, 2].map((i) => ({ label: `${i}`, path: `/data/exp/${folder}/s${i}.tif` }));
const depth = (blank: (name: string) => string) => ({
  tool: "depth",
  status: "complete",
  resolved: { channel: 0, groups: ["A", "B"].map((name) => ({ name, background: blank(name), stacks: stacks(name) })) },
  _environment: { python: "3.13.5", packages: { fluorostats: "0.9.1" } },
});

function renderRecord(config: Record<string, unknown>, files: Run["files"] = []): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RecordTab run={{ path: "/run", files, truncated: false, tool: config.tool, config } as unknown as Run} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function conditionsTable(config: Record<string, unknown>): HTMLElement {
  renderRecord(config);
  return screen.getByRole("region", { name: "Conditions" });
}

describe("the Record's blanks (r12 ood L13)", () => {
  it("names each blank within the dataset's folder, its full path on hover", () => {
    const section = conditionsTable(depth((name) => `/data/exp/${name}/blank.tif`));
    const row = within(section).getByRole("row", { name: /^A/ });
    expect(row.textContent).toContain("A/blank.tif");
    expect(row.textContent).not.toContain("/data/exp");
    expect(within(row).getByTitle("/data/exp/A/blank.tif")).toBeTruthy();
  });

  it("names a blank every condition shares within the dataset's folder too", () => {
    const section = conditionsTable(depth(() => "/data/exp/blanks/blank.tif"));
    expect(section.textContent).toContain("Every condition shares one blank:blanks/blank.tif");
    expect(section.textContent).not.toContain("/data/exp");
  });
});

describe("the dataset's folder a Record names its blanks within", () => {
  it("is the input folder, else the deepest folder holding every stack and blank, else none", () => {
    expect(readRecord(depth((name) => `/data/exp/${name}/blank.tif`))!.datasetFolder).toBe("/data/exp");
    expect(readRecord({ tool: "quant3d", input_dir: "/d/B", files_read: { files: ["/d/B/b1.tif"] } })!.datasetFolder).toBe("/d/B");
    expect(readRecord({ tool: "depth", files_read: { stacks: ["/x/1.tif"], output_dir: "/out" } })!.datasetFolder).toBe("/x");
    expect(readRecord({ tool: "depth", resolved: { groups: [{ name: "A", background: "/x/b.tif", stacks: [{ path: "/y/1.tif" }] }] } })!.datasetFolder).toBeNull();
  });
});

describe("a channel a 2D or 3D run chose itself (r12 S11)", () => {
  it("is named in the Record's settings and in Methods by the name its per-sample table records", () => {
    TABLES["/run/per_file.csv"] = { columns: ["file", "condition", "channel_used"], rows: [["/d/A/a.tif", "A", "1 (Alexa Fluor 488)"], ["/d/B/b.tif", "B", "1 (Alexa Fluor 488)"]], truncated: false };
    const config = { tool: "quant3d", status: "complete", input_dir: "/d", channel: null, condition_from: "parent", files_read: { files: ["/d/A/a.tif", "/d/B/b.tif"] } };
    renderRecord(config, [{ name: "per_file.csv", path: "/run/per_file.csv", kind: "table", size: 100 }]);
    expect(screen.getByRole("region", { name: "Settings" }).textContent).toContain("Alexa Fluor 488 (chosen automatically)");
    expect(screen.getByRole("region", { name: "Methods paragraph" }).textContent).toContain("on 2 z-stacks (Alexa Fluor 488, chosen automatically), grouped");
  });
});

describe("a trend's Record (r12 paper L1)", () => {
  const trend = { tool: "stats", status: "complete", table: "/t/means.csv", group: "time", factor: null, n_boot: 5000, seed: 0, strata: [], analyses: ["trend"], metrics: ["auc_normalized_0_100um", "lambda_um"] };

  it("names the tool by the trend it tested, its measures by their names, and hides what a trend never reads", () => {
    const r = readRecord(trend)!;
    expect(r.toolLabel).toBe("Test a trend");
    const shown = new Map(r.settings.map((s) => [s.key, s.value]));
    expect(shown.get("analyses")).toBe("A trend along the order of the groups");
    expect(shown.get("metrics")).not.toMatch(/auc_normalized|lambda_um/);
    expect(shown.get("metrics")).toContain("; ");
    for (const key of ["factor", "n_boot", "seed", "strata"]) expect(shown.has(key)).toBe(false);
  });

  it("names its group column as the dialog and Methods do, never by the file's own word (r13 paper L1)", () => {
    expect(new Map(readRecord({ ...trend, group: "group" })!.settings.map((s) => [s.key, s.value])).get("group")).toBe("Condition");
    expect(new Map(readRecord(trend)!.settings.map((s) => [s.key, s.value])).get("group")).toBe("Time");
  });

  it("keeps what a run of other tests reads", () => {
    const r = readRecord({ ...trend, analyses: ["bootstrap", "trend"] })!;
    expect(r.toolLabel).not.toBe("Test a trend");
    expect(r.settings.some((s) => s.key === "n_boot")).toBe(true);
  });

  it("says a run of pairs' tests in words, without the settings no test of it read (r14 walk-4)", () => {
    const r = readRecord({ ...trend, factor: "Batch", analyses: ["pairs"], groups: ["A", "B", "C"] })!;
    const shown = new Map(r.settings.map((s) => [s.key, s.value]));
    expect(shown.get("analyses")).toBe("Every pair of groups (Mann–Whitney U), and across all groups (Kruskal–Wallis)");
    for (const key of ["factor", "n_boot", "seed", "strata"]) expect(shown.has(key)).toBe(false);
    const two = new Map(readRecord({ ...trend, analyses: ["pairs", "srh"], factor: "Batch", groups: ["A", "B"] })!.settings.map((s) => [s.key, s.value]));
    expect(two.get("analyses")).toBe("Every pair of groups (Mann–Whitney U); two factors on ranks (Scheirer–Ray–Hare)");
    expect(two.has("factor")).toBe(true);
  });
});

describe("the Methods hint (r15 quant walk S5)", () => {
  it("asks for imaging details on a run of images", () => {
    renderRecord(depth(() => "/data/exp/blank.tif"));
    expect(screen.getByRole("region", { name: "Methods paragraph" }).textContent).toContain("imaging details");
  });

  it("asks for none on a table run", () => {
    renderRecord({ tool: "stats", status: "complete", table: "/t/means.csv", group: "group", analyses: ["pairs"], metrics: ["area_um2"], groups: ["A", "B"] });
    const section = screen.getByRole("region", { name: "Methods paragraph" });
    expect(section.textContent).toContain("Read it through before using it.");
    expect(section.textContent).not.toContain("imaging details");
  });
});

// review r2 N9c: the Methods was one block; it is read in parts, and copied with a blank line between them
describe("the Methods in parts", () => {
  it("draws the conditions and the statistics as paragraphs of their own, and copies them apart", () => {
    renderRecord(depth(() => "/data/exp/blank.tif"));
    const section = screen.getByRole("region", { name: "Methods paragraph" });
    const parts = [...section.querySelectorAll("p")].map((p) => p.textContent ?? "").filter((t) => !t.startsWith("Written only"));
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.some((t) => t.startsWith("Conditions: "))).toBe(true);
    expect(parts.some((t) => t.startsWith("Values are reported per"))).toBe(true);
  });
});

// review r2 N12: "Output folder: output" named a place by its last word
describe("the Output folder in the Record", () => {
  it("is shown as a path, not only its last folder's name", () => {
    renderRecord(depth(() => "/data/exp/blank.tif"));
    const fact = screen.getByText("Output folder").nextElementSibling as HTMLElement;
    expect(fact.textContent).toContain("/run");
    expect(fact.querySelector("[title='/run']")?.textContent).toMatch(/^\//);
  });
});
