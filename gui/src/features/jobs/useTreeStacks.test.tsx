// Explore counts a folder's stacks as a fill does: the same levels down, from the one NEST_LEVELS (r29 app-real N7).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Entry, Listing } from "@/api/types";
import { NEST_LEVELS } from "@/features/experiment/fill";

const D = "/data/Set";
const entry = (dir: string, name: string, kind: Entry["kind"]): Entry => ({ name, path: `${dir}/${name}`, kind, size: 10, modified: 0, format: null, reader_missing: null, stacks: 1 });
const files = vi.fn<(path: string) => Promise<Listing>>();
vi.mock("@/api/client", () => ({ api: { files: (p: string) => files(p) } }));
vi.mock("@/api/hooks", () => ({ keys: { fillTree: (p: string) => ["fillTree", p] }, useRoots: () => ({ data: { roots: ["/data"] } }), useDataset: () => ({ data: undefined }) }));

const { useStacksUnder } = await import("./useTreeStacks");

/** A folder `levels` deep, a stack in each of its folders: /data/Set/L1/L2/…, each holding `s<level>.tif`. */
function nest(levels: number) {
  files.mockImplementation(async (p) => {
    const depth = p === D ? 0 : p.slice(D.length).split("/").length - 1;
    const entries = [entry(p, `s${depth}.tif`, "volume"), ...(depth < levels ? [entry(p, `L${depth + 1}`, "folder")] : [])];
    return { path: p, parent: null, entries };
  });
}

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe("the stacks under a dataset folder", () => {
  it(`are read ${NEST_LEVELS} folders down, as a fill reads them, not one`, async () => {
    nest(NEST_LEVELS);
    const { result } = renderHook(() => useStacksUnder(D), { wrapper });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.paths).toHaveLength(NEST_LEVELS + 1);
    expect(result.current.paths).toContain(`${D}/L1/L2/s2.tif`);
    expect(result.current.deeper).toBe(false);
  });

  it("stop at the levels a fill reads, and say folders lie below", async () => {
    nest(NEST_LEVELS + 2);
    const { result } = renderHook(() => useStacksUnder(D), { wrapper });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.paths).toHaveLength(NEST_LEVELS + 1);
    expect(result.current.deeper).toBe(true);
  });
});
