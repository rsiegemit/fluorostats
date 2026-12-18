// Helpers every end-to-end spec shares: sign in with the launch token and wait
// for API calls, plus a `test` whose pages fail on any console error.

import { realpathSync } from "node:fs";
import path from "node:path";
import { test as base, expect, request, type APIRequestContext, type Locator, type Page, type Response } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { BASE_URL, E2E_BASE, TOKEN } from "./env";
import { OTHER_SETTINGS, SETTING_GROUPS } from "../src/lib/settingGroups";

const TOKEN_HEADER = "X-Fluorostats-Token";

/** Where the interface remembers the analysis chosen last (lib/defaultAnalysis.ts). */
const LAST_ANALYSIS_KEY = "fluorostats.lastAnalysis";

export { expect };

/** In Results › Tables, open the table named `words` ("Per stack", or a file name the app has no words for):
    a segment of the toolbar while the run's tables fit in one, else an option of its pop-up button;
    a run of one table shows its name alone, with nothing to choose. */
export async function chooseTable(scope: Page | Locator, words: string): Promise<void> {
  const segments = scope.getByRole("radiogroup", { name: "Tables" });
  const popup = scope.getByRole("combobox", { name: "Tables" });
  const alone = scope.getByText(words, { exact: true });
  await segments.or(popup).or(alone).first().waitFor();
  if (await segments.count()) await segments.getByRole("radio", { name: words, exact: true }).click();
  else if (await popup.count()) await popup.selectOption({ label: words });
}

/** Open the groups of advanced settings (Image preparation, Threshold, …) under `scope`: the ones named, else every one that
    is shut. A header's name is its group and, after it, what moved in it ("Threshold 1 changed"). */
export async function openSettingGroups(scope: Page | Locator, ...names: string[]): Promise<void> {
  const labels = names.length ? names : [...SETTING_GROUPS.map((g) => g.label), OTHER_SETTINGS];
  const head = (label: string) => scope.getByRole("button", { name: new RegExp(`^${label}( \\d|$)`) });
  // the groups come with the settings, which load after the page: wait for the first of them
  await head(`(${labels.join("|")})`).first().waitFor();
  for (const label of labels) {
    // a group the spec names is one it needs: it may not be drawn yet. Once open it stays open (`useOpenGroups` keeps it by
    // id however often the form is drawn again), so it is clicked once at most: a second click would shut it
    if (names.length) await head(label).first().waitFor();
    else if (!(await head(label).count())) continue;
    if ((await head(label).first().getAttribute("aria-expanded")) === "false") await head(label).first().click();
    await expect(head(label).first()).toHaveAttribute("aria-expanded", "true");
  }
}

/** The fixture folder the server may read, as the server reports paths (symlinks resolved). */
export const dataRoot = () => realpathSync(path.join(E2E_BASE, "data"));

/** Open the launch URL so the server sets the token cookie, then land on `to`. */
export async function login(page: Page, to = "/"): Promise<void> {
  // the fixtures are tracer stacks: these specs start as a user who last chose "Bright regions in a material"
  // (a fresh profile opens on the general analysis instead: generalize.spec)
  await page.addInitScript((key) => localStorage.getItem(key) ?? localStorage.setItem(key, "domains"), LAST_ANALYSIS_KEY);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  // the shell is drawn, and its keyboard shortcuts listen: a key pressed before reaches no one
  await expect(page.getByRole("banner")).toBeAttached();
  if (to === "/") return;
  // Let Explore's first requests finish: Firefox and WebKit log every request a
  // navigation cancels as a console error, which would fail the next page's check.
  await page.waitForLoadState("networkidle");
  await page.goto(to);
}

/** The next successful response of an API call whose path starts with `apiPath` (e.g. "/api/files"). */
export function waitForApi(page: Page, apiPath: string): Promise<Response> {
  return page.waitForResponse((r) => new URL(r.url()).pathname.startsWith(apiPath) && r.ok());
}

/**
 * What Firefox and WebKit log when a navigation cancels a request still in flight
 * (the jobs list refreshes every 2 s, so a navigation can always meet one). The app
 * is same-origin, so WebKit's "access control checks" wording cannot be a real CORS
 * failure. Firefox also logs a running job's event stream that a navigation or the
 * test's end closes as a connection it "can't establish". Chromium logs nothing for these.
 */
export const CANCELLED_BY_NAVIGATION = [
  /was interrupted while the page was loading/,
  /due to access control checks/,
  /can’t establish a connection to the server at \S+\/api\/jobs\/[^/]+\/events\./,
];

/**
 * Every test fails if its page logged a console error or threw an uncaught
 * exception, unless the message matches one of `expectedConsoleErrors`
 * (set with `test.use({ expectedConsoleErrors: [/403/] })` where an error is the point).
 */
export const test = base.extend<{ expectedConsoleErrors: RegExp[]; consoleErrors: string[] }>({
  expectedConsoleErrors: [[], { option: true }],
  consoleErrors: [
    async ({ page, expectedConsoleErrors }, use) => {
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      page.on("pageerror", (e) => errors.push(e.message));
      await use(errors);
      const allowed = [...CANCELLED_BY_NAVIGATION, ...expectedConsoleErrors];
      const unexpected = errors.filter((e) => !allowed.some((re) => re.test(e)));
      expect(unexpected, "console errors").toEqual([]);
    },
    { auto: true },
  ],
});

/** Explore's image: the viewer's keys act while it (or the viewer's toolbar) has focus, so press them here. */
export const image = (page: Page) => page.getByRole("region", { name: "Viewer" }).locator('[role="group"][aria-roledescription="image"]');

/** Choose `item` (e.g. "Make a figure…") from a result panel's "⋯" menu, as a click on it would. */
export async function panelAction(panel: Locator, item: string): Promise<void> {
  await panel.getByRole("button", { name: /^More for / }).click();
  const menu = panel.page().getByRole("menu");
  await menu.getByRole("menuitem", { name: item }).or(menu.getByRole("menuitemcheckbox", { name: item })).click();
}

/** The Explore library's file list (its name is "Files in <folder>"). */
export const libraryList = (page: Page, folder: string) => page.getByRole("listbox", { name: `Files in ${folder}` });

/** On Summary, show the view `name` of those beyond the board (one at a time behind the "More views" switch). */
export async function showView(page: Page, name: string): Promise<void> {
  const choice = page.getByRole("radiogroup", { name: "More views" }).getByRole("radio", { name, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
}

/** The row of `name` in a file list. */
export const fileRow = (list: Locator, name: string) =>
  list.getByRole("option").filter({ has: list.page().getByText(name, { exact: true }) });

/** In the library, list the files it keeps back (a CSV beside stacks, outside a run: it may be any download); a folder
    of tables lists its tables already. */
export async function showOtherFiles(page: Page): Promise<void> {
  const sheet = page.getByRole("dialog", { name: "Library" });
  await sheet.getByRole("listbox").first().waitFor();
  const more = sheet.getByRole("button", { name: /^Show (1 other file|\d+ other files)$/ });
  if (await more.count()) await more.click();
}

/** In Explore, slide the library in: "Open a folder…" with nothing open, "Library" from the rail with a stack open. */
export async function showLibrary(page: Page): Promise<Locator> {
  const sheet = page.getByRole("dialog", { name: "Library" });
  // asked again if a click lands while the screen is still settling (a busy server can delay it)
  await expect(async () => {
    if (!(await sheet.isVisible())) await page.getByRole("button", { name: "Open a folder…" }).or(page.getByRole("button", { name: "Library" })).click();
    await expect(sheet).toBeVisible({ timeout: 2000 });
  }).toPass();
  return sheet;
}

/**
 * In Explore, open the library, browse from the allowed folder ("data") into `folders` and open the
 * stack `file`; resolves once the stage names it. (The library opens on a fresh session's first folder.)
 */
export async function openStack(page: Page, folders: string[], file: string): Promise<void> {
  await showLibrary(page);
  let here = "data";
  for (const folder of folders) {
    await fileRow(libraryList(page, here), folder).dblclick();
    here = folder;
  }
  await fileRow(libraryList(page, here), file).click();
  await expect(page.getByRole("heading", { level: 1, name: file.replace(/\.[^.]+$/, ""), exact: true })).toBeVisible();
}

/** An API client signed in with the token header (for set-up outside the page). */
export const apiClient = (): Promise<APIRequestContext> =>
  request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { [TOKEN_HEADER]: TOKEN } });

/** The two-condition fixture experiment as a "Bright regions in a material" manifest. */
export function experimentManifest(): Record<string, unknown> {
  const dir = path.join(dataRoot(), "experiment");
  const group = (name: string, labels: string[]) => ({
    name,
    background: path.join(dir, name, "blank.tif"),
    stacks: labels.map((label) => ({ label, path: path.join(dir, name, `${label}.tif`), role: "primary" })),
  });
  return { figures: true, groups: [group("Control", ["c1", "c2"]), group("Treated", ["t1", "t2"])] };
}

/** Submit a job through the API and wait until it ends; returns how it ended and where it wrote. */
export async function runJob(data: Record<string, unknown>, timeoutMs = 120_000): Promise<{ id: string; status: string; output_dir: string }> {
  const api = await apiClient();
  try {
    const res = await api.post("/api/jobs", { data });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    let job = { id, status: "", output_dir: "" };
    await expect
      .poll(
        async () => {
          job = (await (await api.get(`/api/jobs/${id}`)).json()) as typeof job;
          return ["succeeded", "failed", "cancelled", "interrupted"].includes(job.status);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);
    return job;
  } finally {
    await api.dispose();
  }
}

/** Submit the fixture experiment through the API and wait until it ends; returns the job id. */
export async function runExperimentJob(label: string, timeoutMs = 120_000): Promise<string> {
  const api = await apiClient();
  try {
    const res = await api.post("/api/jobs", { data: { kind: "domains", label, manifest: experimentManifest() } });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    await expect
      .poll(async () => ((await (await api.get(`/api/jobs/${id}`)).json()) as { status: string }).status, { timeout: timeoutMs })
      .toBe("succeeded");
    return id;
  } finally {
    await api.dispose();
  }
}

/** Serious and critical axe violations on the page as it is, as "rule: target" lines; `skip` names rules owned elsewhere. */
export async function violations(page: Page, skip: string[] = []): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).disableRules(skip).analyze();
  return found.filter((v) => v.impact === "serious" || v.impact === "critical").flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));
}

/** Whether focusing `target` by the keyboard visibly changes the pixels around it. */
export async function focusShows(page: Page, target: Locator, pad = 6): Promise<boolean> {
  // WebKit, like Safari, tabs to every control only with Option held
  const tab = page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
  await target.evaluate((el) => (el as HTMLElement).blur());
  const box = (await target.boundingBox())!;
  const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + 2 * pad, height: box.height + 2 * pad };
  const before = await page.screenshot({ clip, animations: "disabled" });
  // there by the keyboard (Tab off it and back), so it is keyboard focus (:focus-visible) in every engine
  await target.focus();
  await page.keyboard.press(tab);
  await page.keyboard.press(`Shift+${tab}`);
  await expect(target).toBeFocused();
  expect(await target.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  const after = await page.screenshot({ clip, animations: "disabled" });
  return !before.equals(after);
}

/** A run's result view tab (Summary, Tables, Figures, Record), by name. */
export const resultTab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name });

/** The open result view. */
export const resultPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

/** The analysis overlay drawn over the first pane of the image. */
export const objectsOverlay = (page: Page) => page.locator("img[data-overlay-pane]").first();

/** The packed stack of touching nuclei (opened already, or now from the library) in 3D network and coverage, split by
    Blobs, its preview done: a preview that counted objects. */
export async function splitPacked(page: Page, open = true): Promise<void> {
  if (open) await openStack(page, ["dense", "Packed"], "p1.tif");
  const panel = page.getByRole("complementary", { name: "Inspector" });
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await openSettingGroups(panel, "Splitting touching objects");
  await panel.getByRole("combobox", { name: "Split from" }).selectOption("log");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
}
