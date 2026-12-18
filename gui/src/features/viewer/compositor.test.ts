import { describe, expect, it } from "vitest";
import { createCompositor } from "./compositor";
import type { Plane } from "./planes";

/** A WebGL2 context that answers every call and records the ones that free something, in order. */
function fakeGl(freed: string[]) {
  const ext = { loseContext: () => freed.push("loseContext") };
  return new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => {
      if (name === "getExtension") return (n: string) => (n === "WEBGL_lose_context" ? ext : null);
      if (name.startsWith("get") && name.endsWith("Parameter")) return () => true;
      if (name.startsWith("delete")) return () => freed.push(name);
      if (/^[A-Z_0-9]+$/.test(name)) return 0;
      return () => ({});
    },
  });
}

/** One WebGL2 context for its canvas, as a browser keeps it: once lost, a program no longer links and nothing draws. */
function lostOnceGone(calls: string[]) {
  let lost = false;
  const ext = { loseContext: () => ((lost = true), calls.push("loseContext")) };
  return new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => {
      if (name === "getExtension") return (n: string) => (n === "WEBGL_lose_context" ? ext : null);
      if (name.startsWith("get") && name.endsWith("Parameter")) return () => !lost;
      if (name === "drawArrays") return () => !lost && calls.push("drawArrays");
      if (/^[A-Z_0-9]+$/.test(name)) return 0;
      return () => ({});
    },
  });
}

const settled = () => new Promise<void>((done) => queueMicrotask(done));

describe("the WebGL compositor", () => {
  it("lets its context go when disposed with its canvas gone, after freeing what it made in it", async () => {
    const freed: string[] = [];
    const canvas = { isConnected: false, getContext: (kind: string) => (kind === "webgl2" ? fakeGl(freed) : null) } as unknown as HTMLCanvasElement;
    createCompositor(canvas).dispose();
    await settled();
    expect(freed.at(-1)).toBe("loseContext");
    expect(freed).toEqual(expect.arrayContaining(["deleteBuffer", "deleteVertexArray", "deleteProgram"]));
  });

  // r3 M1: StrictMode (the dev server) disposes and creates again on the same canvas, whose one context a loss would end
  it("draws again when created anew on the same canvas, still in the page, after a dispose", async () => {
    const calls: string[] = [];
    const gl = lostOnceGone(calls);
    const canvas = { isConnected: true, width: 0, height: 0, getContext: (kind: string) => (kind === "webgl2" ? gl : null) } as unknown as HTMLCanvasElement;
    createCompositor(canvas).dispose();
    await settled();
    const plane = { width: 1, height: 1, data: new Uint8Array([7]) } as unknown as Plane;
    createCompositor(canvas).draw([plane], [{ min: 0, max: 255, gamma: 1, rgb: [1, 1, 1] }], 1, 1);
    expect(calls).toEqual(["drawArrays"]);
  });
});
