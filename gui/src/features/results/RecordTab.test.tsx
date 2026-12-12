import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Run } from "@/api/types";
import { TEST_CATALOG } from "@/test/catalog";
import { readRecord } from "@/lib/record";
import { RecordTab } from "./RecordTab";

// the served catalog keeps the measures an analysis tests, which the test catalog leaves out
const CATALOG = TEST_CATALOG.map((a) => ({ ...a, tested_metrics: a.tested_metrics ?? [] }));

vi.mock("@/api/hooks", async (orig) => ({
  ...(await orig<typeof import("@/api/hooks")>()),
  useAnalyses: () => ({ data: CATALOG, isPending: false }),
  useCommandCatalog: () => ({ data: [], isPending: false }),
  useJobs: () => ({ data: [], isPending: false }),
  useRun: () => ({ data: undefined, isPending: false }),
  useTable: () => ({ data: undefined, isPending: false, isError: false, error: null }),
}));

const stacks = (folder: string) => [1, 2].map((i) => ({ label: `${i}`, path: `/data/exp/${folder}/s${i}.tif` }));
const depth = (blank: (name: string) => string) => ({
  tool: "depth",
  status: "complete",
  resolved: { channel: 0, groups: ["A", "B"].map((name) => ({ name, background: blank(name), stacks: stacks(name) })) },
  _environment: { python: "3.13.5", packages: { fluorostats: "0.9.1" } },
});

function conditionsTable(config: Record<string, unknown>): HTMLElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RecordTab run={{ path: "/run", files: [], truncated: false, tool: "depth", config } as unknown as Run} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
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
