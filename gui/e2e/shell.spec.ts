// The app shell: sign-in, workspaces, status bar, keyboard focus, basic accessibility.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { CANCELLED_BY_NAVIGATION, dataRoot, expect, login, test, waitForApi } from "./fixtures";
import { PORT } from "./env";

const here = path.dirname(fileURLToPath(import.meta.url));
const pyproject = readFileSync(path.resolve(here, "..", "..", "pyproject.toml"), "utf8");
const VERSION = /^version = "(.+)"$/m.exec(pyproject)![1];

const WORKSPACES = [
  { name: "Explore", url: /\/$/ },
  { name: "Experiment", url: /\/experiment$/ },
  { name: "Results", url: /\/results(\?job=[^&]+)?$/ },
];

const apiStatus = (page: Page, url: string) => page.evaluate((u) => fetch(u).then((r) => r.status), url);
const workspaceLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name, exact: true });

test.describe("sign-in", () => {
  // Opening the app without the launch link: the browser logs the refused requests.
  test.use({ expectedConsoleErrors: [/status of 401/] });

  test("without the launch link the window explains how to connect", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "This window is not connected to FluoroStats" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    // the designed lock-up loads without the token (a static file) and is named
    const logo = page.getByRole("img", { name: "FluoroStats" });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  });

  test("the launch URL sets the token cookie and the API answers", async ({ page, context }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle"); // see login(): no requests cut off mid-flight
    // Probe with the context's request client: it shares the cookie jar but not the console.
    expect((await page.request.get("/api/health")).status()).toBe(401);

    await login(page);
    const cookie = (await context.cookies()).find((c) => c.name === `fs_token_${PORT}`);
    expect(cookie).toMatchObject({ value: "e2e-token", httpOnly: true, sameSite: "Strict" });
    // The token does not stay in the address bar.
    expect(page.url()).not.toContain("token");

    const roots = waitForApi(page, "/api/roots");
    expect(await apiStatus(page, "/api/roots")).toBe(200);
    expect((await (await roots).json()).roots).toEqual([dataRoot()]);
  });

  test.describe("with a wrong token", () => {
    test.use({ expectedConsoleErrors: [/status of 403/] });

    test("the server refuses it and sets no cookie", async ({ page, context }) => {
      const res = await page.goto("/?token=not-the-token");
      expect(res?.status()).toBe(403);
      await expect(page.locator("body")).toContainText("invalid token");
      expect((await context.cookies()).some((c) => c.name === `fs_token_${PORT}`)).toBe(false);
      expect((await page.request.get("/api/health")).status()).toBe(401);
    });
  });
});

test.describe("shell", () => {
  test.beforeEach(async ({ page }) => login(page));

  test("/api/health from the page reports the package version and where its help is", async ({ page }) => {
    const body = await page.evaluate(() => fetch("/api/health").then((r) => r.json()));
    expect(body).toEqual({ status: "ok", version: VERSION, help: expect.stringMatching(/^https:\/\//) });
  });

  test("the top-bar links reach each workspace and mark only it as current", async ({ page }) => {
    for (const ws of [...WORKSPACES].reverse()) {
      await workspaceLink(page, ws.name).click();
      await expect(page).toHaveURL(ws.url);
      for (const other of WORKSPACES) {
        const link = workspaceLink(page, other.name);
        if (other.name === ws.name) await expect(link).toHaveAttribute("aria-current", "page");
        else await expect(link).not.toHaveAttribute("aria-current", "page");
      }
    }
  });

  test("the top bar carries the FluoroStats mark, named, and Explore's first screen no second logo", async ({ page }) => {
    await expect(page.getByRole("banner").getByRole("img", { name: "FluoroStats" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Datasets" })).toBeVisible();
    // the mark names the app once: Home shows no lock-up of its own (Finder and Prism's welcome show none)
    await expect(page.locator(`img[alt="FluoroStats"]`)).toHaveCount(0);
    const favicon = await page.evaluate(() => fetch("/favicon.svg").then((r) => r.text()));
    expect(favicon).toContain("<title>FluoroStats</title>");
  });

  test("with no stack open there is no status bar, in any workspace", async ({ page }) => {
    for (const ws of WORKSPACES) {
      await workspaceLink(page, ws.name).click();
      await expect(page).toHaveURL(ws.url);
      await expect(page.getByRole("contentinfo")).toHaveCount(0);
    }
  });

  test("the desktop window drags from anywhere in the top bar but its controls, the empty left of it too", async ({ page }) => {
    const bar = await page.getByRole("banner").boundingBox();
    const doc = await page.getByRole("banner").getByRole("img", { name: "FluoroStats" }).boundingBox();
    const nav = await page.getByRole("navigation", { name: "Workspaces" }).boundingBox();
    const search = await page.getByRole("banner").getByRole("button", { name: "Search" }).boundingBox();
    // Tauri's own rule (drag.js): the nearest clickable or marked element on the way up decides
    const drags = (x: number, y: number) =>
      page.evaluate(
        ([px, py]) => {
          const clickable = (el: HTMLElement) =>
            ["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL", "SUMMARY"].includes(el.tagName) || (el.hasAttribute("tabindex") && el.getAttribute("tabindex") !== "-1");
          for (let el = document.elementFromPoint(px!, py!) as HTMLElement | null; el; el = el.parentElement) {
            const attr = el.getAttribute("data-tauri-drag-region");
            if (clickable(el) && attr === null) return false;
            if (attr === "deep") return true;
          }
          return false;
        },
        [x, y],
      );
    const mid = bar!.y + bar!.height / 2;
    // the empty bar between the document's name and the workspaces, the mark itself, and above the workspaces
    expect(await drags((doc!.x + doc!.width + nav!.x) / 2 + 40, mid)).toBe(true);
    expect(await drags(doc!.x + doc!.width / 2, mid)).toBe(true);
    expect(await drags(nav!.x + nav!.width / 2, bar!.y + 2)).toBe(true);
    // but never on a control
    expect(await drags(search!.x + search!.width / 2, search!.y + search!.height / 2)).toBe(false);
    expect(await drags(nav!.x + 8, nav!.y + nav!.height / 2)).toBe(false);
  });

  test('"?" and the top bar\'s button open the keyboard shortcuts; Escape closes them', async ({ page }) => {
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await page.getByRole("banner").getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Find a stack or command")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await page.locator("body").press("?");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("an unknown route goes back to Explore", async ({ page }) => {
    await page.waitForLoadState("networkidle"); // see login(): no requests cut off mid-flight
    await page.goto("/no/such/place");
    await expect(page).toHaveURL(/\/$/);
    await expect(workspaceLink(page, "Explore")).toHaveAttribute("aria-current", "page");
  });

  test("each workspace loads without console errors", async ({ page, consoleErrors }) => {
    test.slow(); // three workspaces, each waiting for the network to settle, while other tests run analyses
    await page.waitForLoadState("networkidle"); // see login(): no requests cut off mid-flight
    for (const ws of ["/", "/experiment", "/results"]) {
      await page.goto(ws);
      await page.waitForLoadState("networkidle");
    }
    // a request the next navigation cuts off is not an error of the page (see fixtures)
    expect(consoleErrors.filter((e) => !CANCELLED_BY_NAVIGATION.some((re) => re.test(e)))).toEqual([]);
  });

  test("Tab reaches the workspace links with a visible focus ring", async ({ page, browserName }) => {
    // Safari (WebKit) moves focus to links with Option-Tab by default, as on a Mac.
    const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
    const explore = workspaceLink(page, "Explore");
    for (let i = 0; i < 10 && !(await explore.evaluate((el) => el === el.ownerDocument.activeElement)); i++) {
      await page.keyboard.press(tab);
    }
    await expect(explore).toBeFocused();
    const ring = await explore.evaluate((el) => ({
      visible: el.matches(":focus-visible"),
      shadow: el.ownerDocument.defaultView!.getComputedStyle(el).boxShadow,
    }));
    expect(ring.visible).toBe(true);
    expect(ring.shadow).not.toBe("none");
    expect(ring.shadow).not.toBe("");

    await page.keyboard.press(tab);
    await expect(workspaceLink(page, "Experiment")).toBeFocused();
  });

  test("the current workspace is marked at once when the route changes, not by an animation a hidden window may freeze", async ({ page }) => {
    // A window behind others (the desktop app while a run finishes) does not advance CSS
    // transitions, so a mark that fades across would stay on the workspace just left.
    await page.goto("/experiment");
    await expect(workspaceLink(page, "Experiment")).toHaveAttribute("aria-current", "page");
    await page.mouse.move(0, 400); // away from the top bar
    // G then R from the page itself, never into a field the page may have focused while it loaded; pressed again
    // only if the page had not yet taken its keys
    await expect(async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("g");
      await page.keyboard.press("r");
      await expect(workspaceLink(page, "Results")).toHaveAttribute("aria-current", "page", { timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    const links = page.getByRole("navigation", { name: "Workspaces" }).getByRole("link");
    for (const link of await links.all()) {
      expect(await link.evaluate((el) => getComputedStyle(el).transitionDuration.split(",").every((d) => parseFloat(d) === 0))).toBe(true);
    }
    // the mark is on the new workspace and off the old one, read as the styles settle, not after a fixed wait
    const background = (n: string) => workspaceLink(page, n).evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect.poll(async () => (await background("Experiment")) !== (await background("Results"))).toBe(true);
  });

  test("Escape closes the Runs popover and hands focus back to its button", async ({ page }) => {
    await page.goto("/");
    // the button is the quiet one or the pill, as other tests' runs start and end on the shared server: found afresh
    const runs = page.getByRole("banner").getByRole("button", { name: /^Runs/ });
    const popover = page.getByRole("dialog", { name: "Runs" });
    // opened by the keyboard; again if the button was swapped for the other between focus and Enter
    await expect(async () => {
      await runs.focus();
      await page.keyboard.press("Enter");
      await expect(popover).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    // Escape from inside it, once it has taken focus
    await expect.poll(() => popover.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    // focus is back on the Runs button, whichever of the two is shown now (the locator finds it afresh each try)
    await expect(runs).toBeFocused();
  });

  test("every button has an accessible name and every image has alt text", async ({ page }) => {
    test.slow(); // as above
    await page.waitForLoadState("networkidle"); // see login(): no requests cut off mid-flight
    for (const ws of ["/", "/experiment", "/results"]) {
      await page.goto(ws);
      await page.waitForLoadState("networkidle");
      const buttons = await page.getByRole("button").all();
      expect(buttons.length, `buttons on ${ws}`).toBeGreaterThan(0);
      for (const b of buttons) await expect(b, `a button on ${ws}`).toHaveAccessibleName(/\S/);
      await expect(page.locator("img:not([alt])"), `images without alt on ${ws}`).toHaveCount(0);
      // images a screen reader is given: a view behind Summary's switch is hidden until chosen
      for (const img of await page.locator('[role="img"]:visible').all()) {
        await expect(img, `a role=img element on ${ws}`).toHaveAccessibleName(/\S/);
      }
    }
  });
});
