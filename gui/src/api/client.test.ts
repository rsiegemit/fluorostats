import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, readBytes } from "./client";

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
