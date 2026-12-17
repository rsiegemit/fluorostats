import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPrefs, PrefsStorage, sendPrefs } from "./prefsStorage";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PrefsStorage", () => {
  it("reads from memory and sends what changed to the engine together, shortly after", async () => {
    vi.useFakeTimers();
    const send = vi.fn(async () => undefined);
    const store = new PrefsStorage({ a: "1", b: "2" }, send);
    expect(store.getItem("a")).toBe("1");
    expect(store.getItem("z")).toBeNull();
    expect(store.length).toBe(2);
    expect(store.key(1)).toBe("b");
    expect(store.key(9)).toBeNull();
    store.setItem("c", "3");
    store.removeItem("a");
    store.removeItem("never");
    expect(send).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ c: "3", a: null });
    expect(store.getItem("a")).toBeNull();
    store.clear();
    expect(store.length).toBe(0);
    await store.flush();
    expect(send).toHaveBeenLastCalledWith({ b: null, c: null });
    await store.flush(); // nothing left to send
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("keeps working when the engine cannot be reached", async () => {
    const store = new PrefsStorage({}, async () => Promise.reject(new Error("offline")));
    store.setItem("a", "1");
    await expect(store.flush()).resolves.toBeUndefined();
    expect(store.getItem("a")).toBe("1");
  });

  it("says once when a save fails and sends the kept changes again with the next one (cycle lib #21)", async () => {
    const send = vi.fn(async (_: Record<string, string | null>): Promise<unknown> => Promise.reject(new Error("401")));
    const onFail = vi.fn();
    const store = new PrefsStorage({}, send, onFail);
    store.setItem("a", "1");
    await store.flush();
    store.setItem("b", "2");
    await store.flush();
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith({ a: "1", b: "2" });
    send.mockResolvedValueOnce(undefined);
    store.setItem("c", "3");
    await store.flush();
    expect(send).toHaveBeenLastCalledWith({ a: "1", b: "2", c: "3" });
    await store.flush(); // nothing left once it was saved
    expect(send).toHaveBeenCalledTimes(3);
  });

  // r43: a reload aborted a save in flight, and WebKit raised it as a page error
  it("warns of no save the page dropped as it went, and keeps its changes", async () => {
    const send = vi.fn(async (_: Record<string, string | null>): Promise<unknown> => Promise.reject(new DOMException("The operation was aborted.", "AbortError")));
    const onFail = vi.fn();
    const store = new PrefsStorage({}, send, onFail);
    store.setItem("a", "1");
    await store.flush();
    expect(onFail).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(undefined);
    await store.flush();
    expect(send).toHaveBeenLastCalledWith({ a: "1" });
  });
});

describe("loading and sending", () => {
  it("loads the engine's values, or none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ a: "1" }))));
    expect(await loadPrefs()).toEqual({ a: "1" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    expect(await loadPrefs()).toEqual({});
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await loadPrefs()).toEqual({});
  });

  it("posts changes as JSON", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await sendPrefs({ a: "1", b: null });
    expect(fetchMock).toHaveBeenCalledWith("/api/prefs", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: '{"a":"1","b":null}',
    });
  });
});
