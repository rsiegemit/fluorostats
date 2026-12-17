// A page being left drops the requests on their way as aborted: never a page error, wherever they were asked for (r43).
import { describe, expect, it, vi } from "vitest";

describe("requests the page drops as it is left", () => {
  it("are aborted before WebKit cancels them, and their rejections never surface as page errors", async () => {
    vi.resetModules();
    const { ignoreAbortedRejections, isAborted, leaving } = await import("./leaving");
    const listeners = new Map<string, (e: Event) => void>();
    ignoreAbortedRejections({ addEventListener: (type: string, fn: (e: Event) => void) => void listeners.set(type, fn) } as unknown as Window);
    const rejection = (reason: unknown) => {
      const e = { reason, preventDefault: vi.fn() };
      listeners.get("unhandledrejection")!(e as unknown as Event);
      return e.preventDefault;
    };
    // an abort is handled; any other failure is left to the browser while the page stays
    expect(rejection(new DOMException("aborted", "AbortError"))).toHaveBeenCalled();
    expect(rejection(new TypeError("Load failed"))).not.toHaveBeenCalled();
    expect(isAborted(new Error("500"))).toBe(false);
    // once the page begins to go, what fails is what it dropped (WebKit's own TypeError for a cancelled request)
    window.dispatchEvent(new Event("beforeunload"));
    expect(leaving().signal.aborted).toBe(true);
    expect(rejection(new TypeError("Load failed: access control checks"))).toHaveBeenCalled();
  });
});
