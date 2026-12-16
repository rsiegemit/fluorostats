import { afterEach, describe, expect, it } from "vitest";
import { installChromeMenuGuard, keepsMenu } from "./chromeMenu";

describe("the chrome's right-click", () => {
  afterEach(() => document.body.replaceChildren());

  it("keeps the platform menu in fields, on selectable text and on a selection only", () => {
    document.body.innerHTML = `<header><button id="b">Explore</button></header><input id="i"><table><tbody><tr><td id="c">0.42</td></tr></tbody></table>`;
    expect(keepsMenu(document.getElementById("b"), "")).toBe(false);
    expect(keepsMenu(document.getElementById("i"), "")).toBe(true);
    expect(keepsMenu(document.getElementById("c"), "")).toBe(true);
    expect(keepsMenu(document.getElementById("b"), "copied words")).toBe(true);
  });

  it("stops the browser's menu on a button once installed", () => {
    document.body.innerHTML = `<button id="b">Explore</button>`;
    const uninstall = installChromeMenuGuard();
    const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.getElementById("b")!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    uninstall();
  });
});
