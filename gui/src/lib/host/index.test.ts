import { describe, expect, it } from "vitest";
import { browserHost } from "./browser";
import { host, inDesktopApp, installHost } from "./index";
import { windowTitle } from "@/app/useHostShell";
import type { Host } from "./types";

describe("the host", () => {
  it("is the browser's outside the desktop app", () => {
    expect(inDesktopApp()).toBe(false);
    expect(host.desktop).toBe(false);
  });

  it("names the window after the open dataset", () => {
    expect(windowTitle("Gels 2026")).toBe("Gels 2026 — FluoroStats");
    expect(windowTitle("")).toBe("FluoroStats");
    // a development build's own name, as its menus say (r13 desktop L4)
    expect(windowTitle("Gels 2026", "FluoroStats Dev")).toBe("Gels 2026 — FluoroStats Dev");
  });
});

describe("installHost", () => {
  it("marks the page with where it runs, for desktop.css", () => {
    const root = document.createElement("html");
    installHost(browserHost(), root);
    expect(root.dataset.host).toBe("browser");
    const desktop: Host = { ...browserHost(), desktop: true, platform: "mac" };
    installHost(desktop, root);
    expect([root.dataset.host, root.dataset.platform]).toEqual(["desktop", "mac"]);
  });
});
