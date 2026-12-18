import { act, renderHook } from "@testing-library/react";
import { THUMBS_KEY, UNREADABLE_KEY, dropOldThumbs, readThumbs, readUnreadable, requestThumb, saveThumb, useThumbFailed, useThumbPending, useThumbs, withThumb } from "./thumbs";

const store = (raw: string | null) => ({ getItem: () => raw });

describe("readThumbs", () => {
  it("reads stored pictures and ignores anything malformed", () => {
    expect(readThumbs(store(JSON.stringify({ "/a.oib": "data:a", "/b.oib": 3 })))).toEqual({ "/a.oib": "data:a" });
    expect(readThumbs(store("[1]"))).toEqual({});
    expect(readThumbs(store("{not json"))).toEqual({});
    expect(readThumbs(undefined)).toEqual({});
  });
});

describe("dropOldThumbs", () => {
  it("removes the pictures of an earlier version, and nothing else, so a version bump never leaves them in the prefs", () => {
    localStorage.setItem("fluorostats.thumbs.v2", "{}");
    localStorage.setItem("fluorostats.thumbs.v1", "{}");
    localStorage.setItem(THUMBS_KEY, "{}");
    localStorage.setItem(UNREADABLE_KEY, "[]");
    dropOldThumbs(localStorage);
    expect(localStorage.getItem("fluorostats.thumbs.v2")).toBeNull();
    expect(localStorage.getItem("fluorostats.thumbs.v1")).toBeNull();
    expect(localStorage.getItem(THUMBS_KEY)).toBe("{}");
    expect(localStorage.getItem(UNREADABLE_KEY)).toBe("[]");
    localStorage.clear();
  });
});

describe("withThumb", () => {
  it("makes the new picture the newest and drops the oldest past the cap", () => {
    const got = withThumb({ "/a": "1", "/b": "2", "/c": "3" }, "/a", "9", 3);
    expect(Object.keys(got)).toEqual(["/b", "/c", "/a"]);
    expect(withThumb(got, "/d", "4", 3)).toEqual({ "/c": "3", "/a": "9", "/d": "4" });
  });
});

describe("requestThumb", () => {
  /** Requests the queue made, in order; each answers only when the test says. */
  const made: { url: string; answer: (status: number) => void; fail: () => void }[] = [];
  const realFetch = globalThis.fetch;
  beforeEach(() => {
    made.length = 0;
    globalThis.fetch = ((url: string) =>
      new Promise<Response>((resolve, reject) => {
        made.push({ url, answer: (status) => resolve(new Response(null, { status })), fail: () => reject(new Error("offline")) });
      })) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  /** Let the queue's promises settle. */
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

  it("fetches one picture at a time, the open stack's first, and does not ask again after a stack proved unreadable", async () => {
    const { result } = renderHook(() => [useThumbPending("/q/a.oib"), useThumbPending("/q/b.oib")]);
    act(() => {
      requestThumb("/q/a.oib", "pic-a");
      requestThumb("/q/b.oib", "pic-b");
      requestThumb("/q/c.oib", "pic-c", true);
    });
    expect(result.current).toEqual([true, true]);
    expect(made.map((m) => m.url)).toEqual(["pic-a"]); // one in flight
    made[0]!.answer(204);
    await settle();
    expect(made.map((m) => m.url)).toEqual(["pic-a", "pic-c"]); // the open stack jumped the queue
    made[1]!.answer(204);
    await settle();
    made[2]!.answer(204);
    await settle();
    expect(result.current).toEqual([false, false]);
    act(() => requestThumb("/q/a.oib", "pic-a"));
    expect(made).toHaveLength(3);
    // Regression (M7): an unreadable stack is marked so, and kept for the next page, so it is not fetched again
    expect(renderHook(() => useThumbFailed("/q/a.oib")).result.current).toBe(true);
    expect(readUnreadable(localStorage)).toEqual(expect.arrayContaining(["/q/a.oib", "/q/b.oib", "/q/c.oib"]));
  });

  it("asks again on the next request when the server did not answer: a stack is unreadable only when the server says so", async () => {
    act(() => requestThumb("/q/offline.oib", "pic-o"));
    made[0]!.fail();
    await settle();
    expect(renderHook(() => useThumbFailed("/q/offline.oib")).result.current).toBe(false);
    act(() => requestThumb("/q/offline.oib", "pic-o"));
    expect(made.map((m) => m.url)).toEqual(["pic-o", "pic-o"]);
    made[1]!.answer(500);
    await settle();
  });

  it("reads the stored unreadable stacks and ignores anything malformed", () => {
    expect(readUnreadable(store(JSON.stringify(["/x.oif", 3])))).toEqual(["/x.oif"]);
    expect(readUnreadable(store("{}"))).toEqual([]);
    expect(readUnreadable(store("{not json"))).toEqual([]);
    expect(readUnreadable(undefined)).toEqual([]);
    expect(UNREADABLE_KEY).toMatch(/unreadable/);
  });
});

describe("saveThumb", () => {
  afterEach(() => localStorage.removeItem(THUMBS_KEY));

  it("stores the picture and tells every reader", () => {
    const { result } = renderHook(() => useThumbs());
    act(() => saveThumb("/x/s1.oib", "data:image/jpeg;base64,AA"));
    expect(result.current["/x/s1.oib"]).toBe("data:image/jpeg;base64,AA");
    expect(JSON.parse(localStorage.getItem(THUMBS_KEY)!)).toMatchObject({ "/x/s1.oib": "data:image/jpeg;base64,AA" });
  });

  it("keeps the picture for the session when storage refuses it", () => {
    const full = { setItem: () => { throw new Error("quota"); } };
    expect(() => saveThumb("/x/s2.oib", "data:b", full)).not.toThrow();
    const { result } = renderHook(() => useThumbs());
    expect(result.current["/x/s2.oib"]).toBe("data:b");
  });
});
