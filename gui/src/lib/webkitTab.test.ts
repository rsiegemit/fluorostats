import { isPlainWebKit, tabInto, tabToEveryControl } from "./webkitTab";

describe("plain Tab in WebKit", () => {
  it("tells Safari and the desktop app's web view from Chromium and Firefox", () => {
    expect(isPlainWebKit("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15")).toBe(true);
    expect(isPlainWebKit("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko)")).toBe(true);
    expect(isPlainWebKit("Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36")).toBe(false);
    expect(isPlainWebKit("Mozilla/5.0 (Macintosh; rv:127.0) Gecko/20100101 Firefox/127.0")).toBe(false);
  });
  it("puts every button and link without a tabindex of its own in the Tab order, and keeps the ones that set it", () => {
    document.body.innerHTML = `<button id="a">A</button><a id="b" href="#">B</a><button id="c" tabindex="-1">C</button><button id="d" disabled>D</button><a id="e">no href</a>`;
    tabInto(document);
    const tab = (id: string) => document.getElementById(id)!.getAttribute("tabindex");
    expect([tab("a"), tab("b"), tab("c"), tab("d"), tab("e")]).toEqual(["0", "0", "-1", null, null]);
  });
  it("does nothing outside WebKit", () => {
    document.body.innerHTML = `<button id="a">A</button>`;
    tabToEveryControl(document, false)();
    expect(document.getElementById("a")!.getAttribute("tabindex")).toBeNull();
  });
});
