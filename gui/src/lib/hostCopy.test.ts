import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "./host";
import { cannotDecode, chartNotImage, copyFailedByHand, copyFailedInstead, imageNotMade, noWebGL, pngNotEncoded } from "./hostCopy";

// r43 r1b L11: the desktop app's window is not a browser, and never says it is
const every = () => [noWebGL().title, noWebGL().body, copyFailedByHand(), copyFailedInstead(), pngNotEncoded(), imageNotMade(), chartNotImage(), cannotDecode()];

describe("where a message says the page runs", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says the browser in a browser tab", () => {
    expect(host.desktop).toBe(false);
    expect(noWebGL().title).toBe("3D needs WebGL 2, which this browser has turned off");
    expect(noWebGL().body).toContain("open FluoroStats in a current Chrome, Edge or Firefox");
    expect(copyFailedByHand()).toBe("Copying was blocked by the browser: select the paragraph and copy it by hand.");
    expect(copyFailedInstead()).toBe("The browser blocked copying. Select the text and copy it instead.");
    expect(pngNotEncoded()).toBe("The browser could not encode the PNG.");
  });

  it("never says browser, Chrome, Edge or Firefox in the desktop app", () => {
    vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    expect(noWebGL().title).toBe("3D needs graphics acceleration, which this computer has turned off");
    expect(noWebGL().body).toContain("turn graphics acceleration on");
    expect(copyFailedByHand()).toBe("Copying failed: select the paragraph and copy it.");
    for (const text of every()) expect(text).not.toMatch(/browser|Chrome|Edge|Firefox/i);
  });

  it("is read when asked, so one page's host never fixes another's words", () => {
    const desktop = vi.spyOn(host, "desktop", "get");
    desktop.mockReturnValue(true);
    const inApp = copyFailedByHand();
    desktop.mockReturnValue(false);
    expect(copyFailedByHand()).not.toBe(inApp);
  });
});
