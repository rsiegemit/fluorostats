import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, isDataFolderRefusal, readBytes } from "./client";

function streamed(parts: number[][], length: boolean): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(new Uint8Array(p));
      c.close();
    },
  });
  const n = parts.reduce((k, p) => k + p.length, 0);
  return new Response(body, { headers: length ? { "Content-Length": String(n) } : {} });
}

describe("the object under the pointer", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is asked for with the query's abort signal, so a pointer that moved on cancels the request", async () => {
    const fetch = vi.fn(async () => new Response("null"));
    vi.stubGlobal("fetch", fetch);
    const stop = new AbortController();
    await api.previewObject("p1", 0, 1, 2, stop.signal);
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBe(stop.signal);
  });
});

// r3 L7: the status line was kept as Details under the server's own words too
describe("a refusal's status line", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is kept as its detail only where the server gave no words of its own", async () => {
    const refuse = (body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 500, statusText: "Internal Server Error" })));
    refuse(JSON.stringify({ detail: "the stack is cut short" }));
    expect(await api.files("/d").catch((e: ApiError) => [e.message, e.statusLine])).toEqual(["the stack is cut short", ""]);
    refuse("");
    expect(await api.files("/d").catch((e: ApiError) => e.statusLine)).toBe("500 Internal Server Error");
  });
});

describe("readBytes", () => {
  it("reassembles a streamed body and reports each step against its length", async () => {
    const seen: [number, number | null][] = [];
    const out = await readBytes(streamed([[1, 2], [3], [4, 5, 6]], true), (l, t) => seen.push([l, t]));
    expect([...out]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(seen).toEqual([
      [2, 6],
      [3, 6],
      [6, 6],
    ]);
  });
  it("reports no total when the server did not give one, and reads whole without a listener", async () => {
    const seen: (number | null)[] = [];
    await readBytes(streamed([[1], [2]], false), (_, t) => seen.push(t));
    expect(seen).toEqual([null, null]);
    expect([...(await readBytes(streamed([[7, 8]], true)))]).toEqual([7, 8]);
  });
});

describe("a preview the server refuses (r14 walk-3 L-q)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("asks for the refusal as an answer, so no failed request is logged, and throws it as the refusal it is", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ detail: "a.tif: no live or dead dye" }), { headers: { "X-Refusal-As-Answer": "422" } }));
    vi.stubGlobal("fetch", fetch);
    const err = await api.preview("viability", { path: "/d/a.tif" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, message: "a.tif: no live or dead dye" });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ "X-Refusal-As-Answer": "1" });
  });

  // r31 real-data G-3: opening a file that cannot be read logged "422" for the memory estimate
  it("asks the memory estimate of a stack it cannot read the same way, and throws the reason", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ detail: "cannot read c.tif: the file is cut short" }), { headers: { "X-Refusal-As-Answer": "422" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await api.previewEstimate("quant3d", "/d/c.tif").catch((e: unknown) => e)).toMatchObject({ status: 422, message: "cannot read c.tif: the file is cut short" });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ "X-Refusal-As-Answer": "1" });
  });

  it("asks the same of a stack it cannot read and of a run into its data: no failed request logged (r15 quant walk S4)", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ detail: "cannot read m.oif: its data folder is missing" }), { headers: { "X-Refusal-As-Answer": "422" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await api.meta("/d/m.oif").catch((e: unknown) => e)).toMatchObject({ status: 422, message: "cannot read m.oif: its data folder is missing" });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ "X-Refusal-As-Answer": "1" });
    const detail = { reason: "data_folder", message: "Not started: its folder holds data.", folder: "/d" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { headers: { "X-Refusal-As-Answer": "409" } })));
    const err = await api.submitJob({} as never).catch((e: unknown) => e);
    expect(isDataFolderRefusal(err)).toBe(true);
  });

  it("asks for a folder's run record the same way: a folder of a script's tables has none, and that is no failed request (r29 real-data N-2)", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ detail: "/d/tables is not a results folder" }), { headers: { "X-Refusal-As-Answer": "404" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await api.run("/d/tables").catch((e: unknown) => e)).toMatchObject({ status: 404, message: "/d/tables is not a results folder" });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ "X-Refusal-As-Answer": "1" });
  });

  it("lists a folder since moved as gone the same way: a 404, as the app has always read it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "/d/Copy A does not exist" }), { headers: { "X-Refusal-As-Answer": "404" } })));
    expect(await api.files("/d/Copy A").catch((e: unknown) => e)).toMatchObject({ status: 404, message: "/d/Copy A does not exist" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ path: "/d", parent: null, entries: [] }))));
    expect(await api.files("/d")).toEqual({ path: "/d", parent: null, entries: [] });
  });
});

describe("a refusal with a reason", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("keeps the engine's reason beside its message", async () => {
    const detail = { reason: "permission", message: "/Users/me/Downloads could not be read: Operation not permitted" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail }), { status: 403 })));
    const err = await api.files("/Users/me/Downloads").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, reason: "permission", message: detail.message });
  });
});

describe("a stack's picture", () => {
  it("asks for every channel of a stack, and for a saved figure's PNG only its one plane (r12 walk-2 L15)", () => {
    expect(api.pictureUrl("/d/A/s1.tif", 96)).toContain("all_channels=true");
    expect(api.pictureUrl("/d/run/fig_auc.PNG", 96)).not.toContain("all_channels");
  });
});

// The desktop window (WebKit) gives up on a request at 60 s, while a preview of a large stack computes for minutes: the
// engine finished it, and the panel said the server did not answer (HT-29, Dense nuclei preset). Asked again under one id,
// the engine answers from the computation it made for it.
describe("a preview the window gave up on", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ask = (call: unknown[]) => ((call[1] as RequestInit).headers as Record<string, string>)["X-Fluorostats-Ask"];

  it("is asked again under the same ask id until it is answered", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("The request timed out."))
      .mockRejectedValueOnce(new TypeError("The request timed out."))
      .mockResolvedValue(new Response(JSON.stringify({ id: "p1" })));
    vi.stubGlobal("fetch", fetch);
    expect(await api.preview("quant3d", { path: "/d/a.tif" })).toEqual({ id: "p1" });
    expect(fetch).toHaveBeenCalledTimes(3);
    const ids = fetch.mock.calls.map(ask);
    expect(ids[0]).toBeTruthy();
    expect(new Set(ids).size).toBe(1);
  });

  it("is a new ask each time it is asked for anew", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "p" })));
    vi.stubGlobal("fetch", fetch);
    await api.preview("quant3d", { path: "/d/a.tif" });
    await api.preview("quant3d", { path: "/d/a.tif" });
    expect(ask(fetch.mock.calls[0]!)).not.toBe(ask(fetch.mock.calls[1]!));
  });

  it("gives up after its asks, saying the server did not answer", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Load failed"));
    vi.stubGlobal("fetch", fetch);
    expect(await api.preview("quant3d", { path: "/d/a.tif" }).catch((e: unknown) => e)).toBeInstanceOf(TypeError);
    expect(fetch.mock.calls.length).toBeGreaterThan(1);
  });
});
