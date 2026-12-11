import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { Entry } from "@/api/types";
import { FileList } from "./FileList";

const { api } = vi.hoisted(() => ({
  api: {
    stackHeaders: vi.fn((paths: string[]) => Promise.resolve(paths.map((path) => ({ path, state: "read", reason: "", imaging: { shape: [2, 41, 8, 8], voxel_um: [1, 1, 1], calibrated: true, channels: [], constant: null } })))),
    pictureUrl: (p: string) => `pic:${p}`,
  },
}));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));
const { requestThumb } = vi.hoisted(() => ({ requestThumb: vi.fn() }));
vi.mock("@/lib/thumbs", async (orig) => ({ ...(await orig<typeof import("@/lib/thumbs")>()), requestThumb }));

const folder =(name: string) => ({ name, path: `/d/${name}`, kind: "folder", size: null, modified: 0, format: null, reader_missing: null }) as Entry;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

describe("FileList", () => {
  it("says the row's keyboard action once, under the list, for the current row only", () => {
    const action = () => ({ label: "Use as experiment", icon: null, run: () => {} });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FileList entries={[folder("A"), folder("B"), folder("C")]} label="Files" onOpen={() => {}} action={action} />
      </QueryClientProvider>,
    );
    expect(screen.getAllByText("Shift+Enter: Use as experiment")).toHaveLength(1);
    const rows = screen.getAllByRole("option");
    expect(rows.every((r) => !r.title.includes("Shift+Enter"))).toBe(true);
    const hint = screen.getByText("Shift+Enter: Use as experiment");
    expect(rows[0]).toHaveAttribute("aria-describedby", hint.id);
    expect(rows[1]).not.toHaveAttribute("aria-describedby");
  });

  it("gives every stack row its picture and its channels, planes and date; a long name keeps its end", async () => {
    const stack = { name: "final_with_lumen_A.tif", path: "/d/final_with_lumen_A.tif", kind: "volume", size: 2048, modified: Date.UTC(2026, 2, 3, 12) / 1000, format: "TIFF", reader_missing: null } as Entry;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FileList entries={[folder("A"), stack]} label="Files" onOpen={() => {}} />
      </QueryClientProvider>,
    );
    expect(requestThumb).toHaveBeenCalledWith(stack.path, `pic:${stack.path}`);
    expect(await screen.findByText("2 ch · 41 Z · 3 Mar 2026")).toBeInTheDocument();
    const row = screen.getByRole("option", { name: /^final_with_lumen_A\.tif/ });
    expect(row).toHaveAttribute("title", "/d/final_with_lumen_A.tif\n2 KB");
    expect(screen.getByText("lumen_A.tif")).toBeInTheDocument();
  });
});
