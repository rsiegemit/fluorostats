import { act, renderHook } from "@testing-library/react";
import type { PreviewRequest } from "./requests";
import { usePreview } from "./usePreview";

const { api } = vi.hoisted(() => ({ api: { preview: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const REQ: PreviewRequest = { kind: "quant3d", body: { path: "/d/a.oib", threshold: "otsu" } };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("usePreview", () => {
  it("stops computing when the request becomes null mid-run", async () => {
    let finish: (v: unknown) => void = () => undefined;
    api.preview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook(({ req }: { req: PreviewRequest | null }) => usePreview(req, "scope"), { initialProps: { req: REQ as PreviewRequest | null } });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(result.current.computing).toBe(true);

    rerender({ req: null });
    expect(result.current.computing).toBe(false);
    expect(result.current.startedAt).toBeNull();

    // The superseded answer arrives later and is ignored.
    await act(async () => {
      finish({ id: "p", seconds: 1, scale: 1, summary: {}, table: [], warnings: [] });
      await Promise.resolve();
    });
    expect(result.current.computing).toBe(false);
    expect(result.current.result).toBeNull();
  });

  it("expects a first preview to take the guess from its size, until one was timed here", () => {
    api.preview.mockReturnValue(new Promise(() => undefined));
    const req: PreviewRequest = { kind: "quant3d", body: { path: "/d/never timed.oib" } };
    const { result } = renderHook(() => usePreview(req, "guess", undefined, 42));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(result.current.computing).toBe(true);
    expect(result.current.expected).toBe(42);
  });
});
