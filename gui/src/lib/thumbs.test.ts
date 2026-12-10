import { act, renderHook } from "@testing-library/react";
import { THUMBS_KEY, UNREADABLE_KEY, readThumbs, readUnreadable, requestThumb, saveThumb, useThumbFailed, useThumbPending, useThumbs, withThumb } from "./thumbs";

const store = (raw: string | null) => ({ getItem: () => raw });

describe("readThumbs", () => {
  it("reads stored pictures and ignores anything malformed", () => {
    expect(readThumbs(store(JSON.stringify({ "/a.oib": "data:a", "/b.oib": 3 })))).toEqual({ "/a.oib": "data:a" });
    expect(readThumbs(store("[1]"))).toEqual({});
    expect(readThumbs(store("{not json"))).toEqual({});
    expect(readThumbs(undefined)).toEqual({});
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
  /** Images the queue made, in order; each loads (or fails) only when the test says. */
  const made: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[] = [];
  const Real = globalThis.Image;
  beforeEach(() => {
    made.length = 0;
    globalThis.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = "";
      constructor() {
        made.push(this);
      }
    } as unknown as typeof Image;
  });
  afterEach(() => {
    globalThis.Image = Real;
  });

  it("fetches one picture at a time, the open stack's first, and does not ask again after a failure", () => {
    const { result } = renderHook(() => [useThumbPending("/q/a.oib"), useThumbPending("/q/b.oib")]);
    act(() => {
      requestThumb("/q/a.oib", "mip-a");
      requestThumb("/q/b.oib", "mip-b");
      requestThumb("/q/c.oib", "mip-c", true);
    });
    expect(result.current).toEqual([true, true]);
    expect(made.map((m) => m.src)).toEqual(["mip-a"]); // one in flight
    act(() => made[0]!.onerror!());
    expect(made.map((m) => m.src)).toEqual(["mip-a", "mip-c"]); // the open stack jumped the queue
    act(() => made[1]!.onerror!());
    act(() => made[2]!.onerror!());
    expect(result.current).toEqual([false, false]);
    act(() => requestThumb("/q/a.oib", "mip-a"));
    expect(made).toHaveLength(3);
    // Regression (M7): an unreadable stack is marked so, and kept for the next page, so it is not fetched again
    expect(renderHook(() => useThumbFailed("/q/a.oib")).result.current).toBe(true);
    expect(readUnreadable(localStorage)).toEqual(expect.arrayContaining(["/q/a.oib", "/q/b.oib", "/q/c.oib"]));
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
