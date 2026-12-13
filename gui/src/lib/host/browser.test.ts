import { afterEach, describe, expect, it, vi } from "vitest";
import { browserHost, platformOf } from "./browser";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("platformOf", () => {
  it("reads the browser's platform", () => {
    expect(platformOf("MacIntel")).toBe("mac");
    expect(platformOf("Win32")).toBe("windows");
    expect(platformOf("Linux x86_64")).toBe("linux");
    expect(platformOf()).toBe("linux"); // jsdom names none
  });
});

describe("the browser host", () => {
  const host = browserHost();

  it("is a browser tab: no native choosers, menu bar, drops or Show in Finder", async () => {
    expect(host.desktop).toBe(false);
    expect(host.revealLabel).toBeNull();
    await host.ready();
    expect(await host.pickFolder()).toBeNull();
    expect(await host.pickFiles({ title: "t", filter: { name: "n", extensions: [] } })).toBeNull();
    await host.setMenu({ app: [], file: [], recent: [], view: [], help: [] });
    await host.reveal("/x");
    host.setBusy(true);
    host.runFinished("j1", "Gels finished", "Open FluoroStats to see its results.");
    const handler = vi.fn();
    host.onDrop(handler)();
    host.onOpened(handler)();
    expect(handler).not.toHaveBeenCalled();
  });

  it("downloads what it saves", async () => {
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.getAttribute("href")!, download: this.download });
    });
    const created = vi.fn(() => "blob:1");
    const revoked = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL: created, revokeObjectURL: revoked });
    vi.useFakeTimers();
    expect(await host.saveFile(new Blob(["x"]), "a.csv")).toBe("a.csv");
    expect(await host.saveUrl("/api/raw?path=b", "b.csv")).toBe("b.csv");
    expect(await host.saveUrl("/api/raw?path=c&download=true", "Run — Per stack.csv")).toBe("Run — Per stack.csv");
    vi.runAllTimers();
    vi.useRealTimers();
    expect(clicked).toEqual([
      { href: "blob:1", download: "a.csv" },
      { href: "/api/raw?path=b", download: "b.csv" },
      { href: "/api/raw?path=c&download=true&name=Run%20%E2%80%94%20Per%20stack.csv", download: "Run — Per stack.csv" },
    ]);
    expect(revoked).toHaveBeenCalledWith("blob:1");
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });

  it("opens files and links in a new tab", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    await host.openFile("/r/f.pdf", "/api/raw?path=/r/f.pdf");
    await host.openExternal("https://example.org");
    expect(open.mock.calls).toEqual([
      ["/api/raw?path=/r/f.pdf", "_blank", "noopener"],
      ["https://example.org", "_blank", "noopener"],
    ]);
  });

  it("copies, titles, alerts, and asks the server for the version", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await host.copyText("/r");
    expect(writeText).toHaveBeenCalledWith("/r");
    host.setTitle("Gels — FluoroStats");
    expect(document.title).toBe("Gels — FluoroStats");
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await host.notify("hello");
    expect(alert).toHaveBeenCalledWith("hello");
    // no system sheet in a browser: the page asks in place
    expect(await host.confirm({ title: "Stop?", message: "", ok: "Stop", cancel: "Keep" })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version: "0.9.1" }))));
    expect(await host.version()).toBe("0.9.1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    expect(await host.version()).toBe("");
  });

  it("remembers in localStorage, or nowhere when the browser blocks it", () => {
    expect(host.storage()).toBe(window.localStorage);
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(host.storage()).toBeUndefined();
  });
});
