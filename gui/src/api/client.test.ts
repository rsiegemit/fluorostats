import { describe, expect, it } from "vitest";
import { readBytes } from "./client";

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
