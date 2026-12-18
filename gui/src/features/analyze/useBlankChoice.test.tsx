// r33 real-data E-2: Explore takes the blank the run takes, however many stacks the condition holds.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Entry } from "@/api/types";
import { useBlankChoice } from "./useBlankChoice";

const { api } = vi.hoisted(() => ({ api: { files: vi.fn(), meta: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const FOLDER = "/farm/syn70";
const entry = (name: string): Entry => ({ name, path: `${FOLDER}/${name}`, kind: "volume", size: 1000, modified: 0, format: "TIFF", reader_missing: null });
const SLICES: Record<string, number> = { "A_70.tif": 20, "A blank 8st.tif": 8, "A blank 20st.tif": 20 };

function listAs(names: string[]) {
  api.files.mockResolvedValue({ path: FOLDER, parent: "/farm", entries: names.map(entry) });
  api.meta.mockImplementation(async (path: string) => ({ shape: [1, SLICES[path.split("/").pop()!] ?? 8, 64, 64] }));
}
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const stacks = Array.from({ length: 70 }, (_, i) => `A_${i + 1}.tif`);

beforeEach(() => vi.clearAllMocks());

describe("the blank Explore takes for a depth stack", () => {
  it("is the one that reaches the deepest of a condition's 70 stacks, the 70th being the deepest", async () => {
    listAs([...stacks, "A blank 8st.tif", "A blank 20st.tif"]);
    const { result } = renderHook(() => useBlankChoice(`${FOLDER}/A_1.tif`, true, true, {}), { wrapper });
    await waitFor(() => expect(result.current.blankSettled).toBe(true));
    expect(result.current.blank).toBe(`${FOLDER}/A blank 20st.tif`);
  });

  it("reads no sibling's header when the condition has one blank, none is set aside", async () => {
    listAs([...stacks, "A blank 20st.tif"]);
    const { result } = renderHook(() => useBlankChoice(`${FOLDER}/A_1.tif`, true, true, {}), { wrapper });
    await waitFor(() => expect(result.current.blankSettled).toBe(true));
    expect(result.current.blank).toBe(`${FOLDER}/A blank 20st.tif`);
    expect(api.meta).toHaveBeenCalledTimes(2);
  });

  // a request dropped on its way (no answer at all) is asked again: one lost answer never sets the blank aside for the session
  it("keeps a blank whose header was dropped once", async () => {
    listAs([...stacks, "A blank 8st.tif", "A blank 20st.tif"]);
    const read = api.meta.getMockImplementation()!;
    let dropped = false;
    api.meta.mockImplementation(async (path: string) => {
      if (path.endsWith("A blank 20st.tif") && !dropped) {
        dropped = true;
        throw new TypeError("Load failed");
      }
      return read(path);
    });
    const { result } = renderHook(() => useBlankChoice(`${FOLDER}/A_1.tif`, true, true, {}), { wrapper });
    await waitFor(() => expect(result.current.blankSettled).toBe(true), { timeout: 4000 });
    expect(result.current.blank).toBe(`${FOLDER}/A blank 20st.tif`);
  });
});
