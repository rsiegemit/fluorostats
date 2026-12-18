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

  // HT-29: the Dense nuclei preset took 3 min, and the line said "about 10 s left" from the default settings' preview
  it("times a preview by its own settings, never by the stack's preview with other settings", async () => {
    const out = { id: "p", seconds: 1, scale: 1, summary: {}, table: [], warnings: [] };
    api.preview.mockResolvedValue(out);
    const path = "/d/timed by settings.oib";
    const plain: PreviewRequest = { kind: "quant3d", body: { path, split_seeds: "none" } };
    const dense: PreviewRequest = { kind: "quant3d", body: { path, split_seeds: "dog" } };
    const { result, rerender } = renderHook(({ req }: { req: PreviewRequest }) => usePreview(req, "timed", undefined, 42), { initialProps: { req: plain } });
    await act(async () => {
      vi.advanceTimersByTime(10_000);
      await Promise.resolve();
    });
    expect(result.current.result).not.toBeNull();
    api.preview.mockReturnValue(new Promise(() => undefined));
    rerender({ req: dense });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(result.current.computing).toBe(true);
    expect(result.current.expected).toBeNull();
    expect(result.current.timed).toBe(false);
  });

  it("marks the result shown as out of date while other settings compute, and after they failed", async () => {
    api.preview.mockResolvedValue({ id: "p", seconds: 1, scale: 1, summary: {}, table: [], warnings: [] });
    const a: PreviewRequest = { kind: "quant3d", body: { path: "/d/s.oib", sigma: 1 } };
    const b: PreviewRequest = { kind: "quant3d", body: { path: "/d/s.oib", sigma: 2 } };
    const { result, rerender } = renderHook(({ req }: { req: PreviewRequest }) => usePreview(req, "stale"), { initialProps: { req: a } });
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(result.current.stale).toBe(false);
    api.preview.mockRejectedValue(new TypeError("The request timed out."));
    rerender({ req: b });
    expect(result.current.stale).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.computing).toBe(false);
    expect(result.current.stale).toBe(true);
  });
});
