import { describe, expect, it } from "vitest";
import { createCompositor } from "./compositor";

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

describe("the WebGL compositor", () => {
  it("lets its context go when disposed, after freeing what it made in it", () => {
    const freed: string[] = [];
    const canvas = { getContext: (kind: string) => (kind === "webgl2" ? fakeGl(freed) : null) } as unknown as HTMLCanvasElement;
    createCompositor(canvas).dispose();
    expect(freed.at(-1)).toBe("loseContext");
    expect(freed).toEqual(expect.arrayContaining(["deleteBuffer", "deleteVertexArray", "deleteProgram"]));
  });
});
