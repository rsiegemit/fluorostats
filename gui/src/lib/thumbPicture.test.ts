import { describe, expect, it } from "vitest";
import { channelNames, composite, stageColours } from "./thumbPicture";

/** An RGBA grey image `width` × `height` whose level at (x, y) is `level(x, y)`. */
function grey(width: number, height: number, level: (x: number, y: number) => number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = level(x, y);
      out[o + 3] = 255;
    }
  return out;
}

const at = (px: Uint8ClampedArray, width: number, x: number, y: number) => Array.from(px.slice((y * width + x) * 4, (y * width + x) * 4 + 3));

describe("channelNames", () => {
  it("reads the server's percent-encoded list, and nothing else", () => {
    expect(channelNames(encodeURIComponent(JSON.stringify(["DAPI", "Channel 2"])))).toEqual(["DAPI", "Channel 2"]);
    expect(channelNames(encodeURIComponent(JSON.stringify(["细胞核", "قناة"])))).toEqual(["细胞核", "قناة"]);
    for (const bad of [null, "", "%E0%A4%A", encodeURIComponent("[]"), encodeURIComponent("[1]"), encodeURIComponent('{"a":1}')]) expect(channelNames(bad)).toBeNull();
  });
});

describe("composite", () => {
  it("paints each channel's tile in its colour and adds them, clipped at white", () => {
    // two 2 × 1 tiles side by side: channel 1 bright on the left pixel, channel 2 on both
    const img = grey(4, 1, (x) => [255, 0, 128, 128][x]!);
    const px = composite(img, 4, 1, [
      [0, 1, 0],
      [1, 0, 0],
    ]);
    expect(px).toHaveLength(2 * 1 * 4);
    expect(at(px, 2, 0, 0)).toEqual([255, 255, 0]); // green + red
    expect(at(px, 2, 1, 0)).toEqual([255, 0, 0]); // red alone, stretched to its highlight
    expect(px[3]).toBe(255);
  });

  it("brings a faint stain up to its highlights, but never stretches an empty channel's noise to white", () => {
    const faint = grey(100, 1, (x) => (x < 99 ? 20 : 100)); // 1 % of pixels at 100
    const px = composite(faint, 100, 1, [[1, 1, 1]]);
    expect(at(px, 100, 99, 0)[0]).toBe(255); // the highlight at full brightness
    const noise = grey(10, 1, (x) => x % 3); // levels 0–2 only
    expect(Math.max(...composite(noise, 10, 1, [[1, 1, 1]]).filter((_, i) => i % 4 === 0))).toBeLessThan(16);
  });

  it("takes any number of channels, each its own tile", () => {
    const n = 7;
    const px = composite(grey(n * 3, 2, () => 200), n * 3, 2, Array.from({ length: n }, () => [0.1, 0.1, 0.1] as const));
    expect(px).toHaveLength(3 * 2 * 4);
  });
});

describe("stageColours", () => {
  it("gives a stack's channels the colours the stage gives them, one channel grey", () => {
    expect(stageColours(["Channel 1"])).toHaveLength(1);
    expect(stageColours(["DAPI", "GFP", "mCherry", "Channel 4"])).toHaveLength(4);
  });
});
