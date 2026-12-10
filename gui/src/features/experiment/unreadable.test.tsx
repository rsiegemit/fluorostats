import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { markUnreadable, reasonOf, unreadableSentence, useUnreadable } from "./unreadable";

const { api } = vi.hoisted(() => ({ api: { meta: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe("unreadable stacks", () => {
  it("takes why from the server's message, and says it plainly until the server has", () => {
    expect(reasonOf("cannot read zero bytes.tif: zero bytes.tif: the file is empty (0 bytes)", "zero bytes.tif")).toBe("the file is empty (0 bytes)");
    expect(reasonOf("422 Unprocessable Entity", "a.tif")).toBe("it can't be read");
    expect(reasonOf(undefined, "a.tif")).toBe("it can't be read");
  });

  it("says each file and why in one sentence, and what the run does with them", () => {
    expect(unreadableSentence(new Map())).toBeNull();
    // a reason that ends its own sentence does not end it twice
    expect(unreadableSentence(new Map([["/d/a.oib", "the plane files do not match, so it is not read."]]))).toBe(
      "1 file can't be read: a — the plane files do not match, so it is not read. The run measures the rest and lists it as not measured.",
    );
    expect(unreadableSentence(new Map([["/d/B/cut.tif", "the file is truncated or damaged"]]))).toBe(
      "1 file can't be read: cut — the file is truncated or damaged. The run measures the rest and lists it as not measured.",
    );
    expect(
      unreadableSentence(
        new Map([
          ["/d/not a tiff.tif", "not a TIFF file (it has no TIFF header)"],
          ["/d/zero bytes.ome.tif", "the file is empty (0 bytes)"],
        ]),
      ),
    ).toBe("2 files can't be read: not a tiff — not a TIFF file (it has no TIFF header); zero bytes — the file is empty (0 bytes). The run measures the rest and lists these as not measured.");
  });

  it("names only the stacks the server could not read, with the reason their metadata gives", async () => {
    api.meta.mockRejectedValue(new ApiError(422, "cannot read gone.tif: gone.tif: the file is empty (0 bytes)"));
    const { result } = renderHook(() => useUnreadable(["/d/ok.tif", "/d/gone.tif"]), { wrapper });
    expect(result.current.size).toBe(0);
    act(() => {
      markUnreadable("/d/gone.tif");
      markUnreadable("/d/gone.tif"); // once is enough
    });
    expect([...result.current]).toEqual([["/d/gone.tif", "it can't be read"]]);
    await waitFor(() => expect(result.current.get("/d/gone.tif")).toBe("the file is empty (0 bytes)"));
    expect(api.meta).toHaveBeenCalledTimes(1);
    expect(api.meta).toHaveBeenCalledWith("/d/gone.tif");
  });
});
