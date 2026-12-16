import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import type { Analysis, PreviewEstimate } from "@/api/types";
import { useMemoryNote } from "./useMemoryNote";

const { api } = vi.hoisted(() => ({ api: { previewEstimate: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const GB = 1e9;
const pool = { name: "downsample_xy", label: "Pool pixels across", kind: "integer", default: 1 };
const QUANT3D = { id: "quant3d", preview_fields: ["downsample_xy"], params: [pool] } as unknown as Analysis;
const DEPTH = { id: "depth", preview_fields: ["windows"], params: [] } as unknown as Analysis;
const TOO_BIG: PreviewEstimate = { peak_bytes: 34 * GB, analysis_bytes: 34 * GB, limit_bytes: 24 * GB, seconds: 128, fits: false, downsample_xy: 3, region: [0, 1, 0, 1], region_seconds: 1 };
const PATH = "/data/Tubes/tube 1.tif";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

afterEach(() => vi.clearAllMocks());

describe("useMemoryNote", () => {
  it("says before Run when a stack needs more memory than this computer allows, and how to fit it", async () => {
    api.previewEstimate.mockResolvedValue(TOO_BIG);
    const { result } = renderHook(() => useMemoryNote(QUANT3D, PATH, { downsample_xy: 2 }), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      title: "Each stack like tube 1 needs about 34 GB of memory, more than the 24 GB this computer allows",
      text: "The run may be very slow or stop. Set Pool pixels across to 3 or more to fit, which changes the results.",
    });
    expect(api.previewEstimate).toHaveBeenCalledWith("quant3d", PATH, 2);
  });

  it("says nothing when the stack fits, or for an analysis that cannot pool pixels", async () => {
    api.previewEstimate.mockResolvedValue({ ...TOO_BIG, fits: true });
    const fits = renderHook(() => useMemoryNote(QUANT3D, PATH, {}), { wrapper });
    await waitFor(() => expect(api.previewEstimate).toHaveBeenCalledWith("quant3d", PATH, undefined));
    expect(fits.result.current).toBeNull();
    const depth = renderHook(() => useMemoryNote(DEPTH, PATH, {}), { wrapper });
    expect(depth.result.current).toBeNull();
    expect(api.previewEstimate).toHaveBeenCalledTimes(1);
  });
});
