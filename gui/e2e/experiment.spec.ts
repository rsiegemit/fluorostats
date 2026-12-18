// Experiment: carry tuned settings from Analyze, fill conditions from a folder, arrange
// the stacks (select, bulk actions, drag and its keyboard path, the control), run, and
// follow the run on the Running screen until Results opens.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, fileRow, login, openStack, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const jobsButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Runs/ });
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
// a stack's tile is named by its stack, and says so when it is an extra field
const tile = (page: Page, cond: string, name: string) => condition(page, cond).getByRole("button", { name: new RegExp(`^${name}(, extra field)?$`) });
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;

test("Set up the experiment from Explore fills two conditions from a folder, runs them and opens the results", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  // No "experiment" in the label: palette.spec searches for that word among recent runs.
  const label = `E2E run ${Date.now()}`;
  await login(page);

  // Take one stack's analysis to Experiment; no setting was moved from the stack's own, so none is said to be tuned.
  await openStack(page, ["experiment", "Control"], "c1.tif");
  await page.getByRole("complementary", { name: "Inspector" }).getByRole("button", { name: "Set up the experiment" }).click();
  await expect(page).toHaveURL(/\/experiment$/);
  await expect(side(page).getByRole("heading", { level: 2, name: "Bright regions in a material" })).toBeVisible();
  await expect(side(page).getByText("As tuned on c1.tif in Explore")).toHaveCount(0);

  // Set up the experiment sets it up (r13 walk-1 M-g): filled from the open dataset, one condition per sub-folder, the
  // one named Control first as the control, never a choice of three buttons first.
  for (const [name, files, summary] of [
    ["Control", ["c1", "c2"], "The control, 2 stacks"],
    ["Treated", ["t1", "t2"], "2 stacks"],
  ] as const) {
    const block = condition(page, name);
    await expect(block.getByRole("textbox", { name: `Name of ${name}` })).toHaveValue(name);
    await expect(block.getByText(summary, { exact: true })).toBeVisible();
    await expect(block.getByRole("button", { name: `Blank of ${name}: blank.tif` })).toBeVisible();
    for (const file of files) await expect(tile(page, name, file)).toBeVisible();
    await expect(tile(page, name, "blank")).toHaveCount(0);
  }
  await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
  await expect(page.getByText("4 stacks from experiment, in two conditions. Control is the control.")).toBeVisible();
  await expect(side(page).getByText("Ready to run.")).toBeVisible();

  // Name the run so it can be told apart in the job list, then run it.
  await side(page).getByRole("textbox", { name: "Run name" }).fill(label);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  // pressed from the keyboard, focus lands on the Running screen's title, not the page
  // (another test's finished-run toast may land meanwhile: Enter goes only once Run has the focus)
  await expect(async () => {
    await run.focus();
    await expect(run).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Enter");

  // The Running screen: every stack in a row, the log folded away, and Stop.
  await expect(page).toHaveURL(/\/experiment\?job=[^&]+/);
  const jobId = new URL(page.url()).searchParams.get("job")!;
  const stacks = page.getByRole("table", { name: "Stacks" });
  await expect(stacks.getByRole("row")).toHaveCount(5); // header + 4 stacks
  await expect(page.getByRole("button", { name: "Show log" })).toHaveAttribute("aria-expanded", "false");
  // (the run may already have opened Results: either way focus is on the view's title)
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused();

  // When it finishes, Results opens on it.
  await expect(page).toHaveURL(new RegExp(`/results\\?job=${jobId}`), { timeout: JOB_TIMEOUT });
  // and focus follows to the run's title there, a landing that draws no focus box
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused();
  const ring = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement!);
    return [style.boxShadow, style.outlineStyle];
  });
  expect(ring).toEqual(["none", "none"]);
});

test("reached by its tab, an empty experiment offers its ways in, and the folder picker counts before it fills", async ({ page }) => {
  await login(page);
  await openStack(page, ["experiment", "Control"], "c1.tif");
  await page.getByRole("banner").getByRole("link", { name: "Experiment" }).click();
  await expect(page).toHaveURL(/\/experiment$/);
  // nothing is filled unasked: Set up the experiment was not chosen
  await expect(page.getByRole("button", { name: "Fill from experiment" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(0);
  await page.getByRole("button", { name: "Fill from a folder" }).click();
  const picker = page.getByRole("group", { name: "Folder holding the conditions" });
  const folders = picker.getByRole("listbox", { name: "Folders in experiment" });
  await expect(folders).toBeVisible();
  // what the fill will make is counted before it is confirmed
  await expect(picker.getByText("2 conditions, 4 stacks", { exact: true })).toBeVisible();
  // a click on a sub-folder only highlights it: the button still fills from the folder in view
  await fileRow(folders, "Control").click();
  await expect(picker.getByRole("listbox", { name: "Folders in experiment" })).toBeVisible();
  await picker.getByRole("button", { name: "Fill from “experiment”" }).click();
  await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
});

test("Stop the run from the keyboard keeps focus on the screen, on a heading", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page, experimentFolder());
  await expect(side(page).getByText("Ready to run.")).toBeVisible();
  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E stop ${Date.now()}`);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  // Run lands focus on the running view's title once it shows (unless a key is pressed meanwhile): a scripted focus
  // on Stop before that landing would be taken back off it
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeFocused();
  const stop = page.getByRole("button", { name: "Stop the run" });
  await stop.focus();
  await page.keyboard.press("Enter");
  // Stop asks first, in place (a browser has no system sheet): Keep running has the focus
  const ask = page.getByRole("group", { name: "Stop the run?" });
  await expect(ask.getByRole("button", { name: "Keep running" })).toBeFocused();
  await ask.getByRole("button", { name: "Stop the run" }).focus();
  await page.keyboard.press("Enter");
  await expect(stop).toHaveCount(0, { timeout: JOB_TIMEOUT });
  await expect(page.locator(":focus")).toHaveCount(1);
  expect(await page.evaluate(() => /^H[1-3]$/.test(document.activeElement?.tagName ?? ""))).toBe(true);
});

test("a run that finishes after Explore is shown stays there: the top bar's notice says so, never a false Results are open", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const label = `E2E away ${Date.now()}`;
  await login(page, experimentFolder());
  await expect(side(page).getByText("Ready to run.")).toBeVisible();
  await side(page).getByRole("textbox", { name: "Run name" }).fill(label);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  await expect(page).toHaveURL(/\/experiment\?job=/);
  await page.getByRole("navigation").getByRole("link", { name: "Explore" }).click();
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  // the finish notice in the top bar names the run, and the window stays where it was
  const notice = page.getByRole("banner").getByRole("status").filter({ hasText: label });
  await expect(notice).toContainText("finished", { timeout: JOB_TIMEOUT });
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByText(/Results are open\./)).toHaveCount(0);
});

test("the Experiment tab takes Explore's latest tune every time it is shown, and says so only while it holds", async ({ page }) => {
  const workspace = (name: string) => page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name, exact: true });
  const tuneSmallest = async (value: string) => {
    const box = page.getByRole("complementary", { name: "Inspector" }).getByRole("textbox", { name: "Smallest structure value" });
    await box.fill(value);
    await box.press("Enter");
  };
  const smallest = () => side(page).getByRole("textbox", { name: "Smallest structure value" });
  await login(page);
  await openStack(page, ["experiment", "Control"], "c1.tif");

  // The first visit by the tab carries the tune, as the button would.
  await tuneSmallest("21");
  await workspace("Experiment").click();
  await expect(side(page).getByText("As tuned on c1.tif in Explore")).toBeVisible();
  await expect(smallest()).toHaveValue("21");

  // A later tune in Explore is taken when Experiment is shown again.
  await workspace("Explore").click();
  await tuneSmallest("23");
  await workspace("Experiment").click();
  await expect(smallest()).toHaveValue("23");
  await expect(side(page).getByText("As tuned on c1.tif in Explore")).toBeVisible();

  // Changed here, the settings no longer claim to be the tune; coming back without a new tune keeps them.
  await smallest().fill("30");
  await smallest().press("Enter");
  await expect(side(page).getByText("As tuned on c1.tif in Explore")).toHaveCount(0);
  await expect(side(page).getByText("Tuned on c1.tif in Explore, then changed here")).toBeVisible();
  await workspace("Explore").click();
  await workspace("Experiment").click();
  await expect(smallest()).toHaveValue("30");
});

test("the Library dock takes focus into its filter when shown, and hands it back to its button when hidden", async ({ page }) => {
  await login(page, experimentFolder());
  const open = page.getByRole("button", { name: "Library", exact: true });
  await open.focus();
  await page.keyboard.press("Enter");
  const dock = page.getByRole("complementary", { name: "Library" });
  await expect(dock.getByRole("textbox", { name: "Filter this folder" })).toBeFocused();
  await dock.getByRole("button", { name: "Hide the library" }).focus();
  await page.keyboard.press("Enter");
  await expect(open).toBeFocused();
});

test("the jobs pill shows progress while a run is going, and lists it as finished afterwards", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const label = `E2E jobs ${Date.now()}`;
  // Start from the experiment folder through the library's "Use as experiment" link (?folder=).
  await login(page, experimentFolder());
  await expect(side(page).getByText("Ready to run.")).toBeVisible();
  await side(page).getByRole("textbox", { name: "Run name" }).fill(label);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  await expect(page).toHaveURL(/\/experiment\?job=/);

  // While it is queued or running the button names the work and shows a progress line.
  await expect(jobsButton(page)).toHaveAccessibleName(/^Runs: .+/, { timeout: 15_000 });
  await jobsButton(page).click();
  const popover = page.getByRole("dialog", { name: "Runs" });
  const row = popover.getByRole("listitem").filter({ hasText: label });
  await expect(row).toBeVisible();

  // When it ends, the row says Finished and offers the results.
  await expect(row.getByText("Finished", { exact: true })).toBeVisible({ timeout: JOB_TIMEOUT });
  await expect(row.getByRole("button", { name: /^Open results: / })).toBeVisible();
  await expect(row).toContainText("Bright regions");
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
});

test("a whole condition moves by dragging its grip, and the experiment is kept while Explore is shown", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(tile(page, "Control", "c1")).toBeVisible();
  const names = () => page.getByRole("region", { name: /^Condition / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(await names()).toEqual(["Condition Control", "Condition Treated"]);
  await page.getByRole("button", { name: "Move Treated up or down" }).dragTo(condition(page, "Control"), { targetPosition: { x: 40, y: 4 } });
  await expect.poll(names).toEqual(["Condition Treated", "Condition Control"]);
  await side(page).getByRole("textbox", { name: "Run name" }).fill("Kept while away");
  await side(page).getByRole("textbox", { name: "Run name" }).blur();

  // To Explore and back (G E, G X): the conditions, their order and the title are as left.
  await page.locator("body").press("g");
  await page.locator("body").press("e");
  await expect(page).toHaveURL(/\/$/);
  await page.locator("body").press("g");
  await page.locator("body").press("x");
  await expect(page).toHaveURL(/\/experiment$/);
  await expect.poll(names).toEqual(["Condition Treated", "Condition Control"]);
  await expect(tile(page, "Control", "c1")).toBeVisible();
  await expect(side(page).getByRole("textbox", { name: "Run name" })).toHaveValue("Kept while away");
});

test("stacks move with the keyboard, by dragging and from the bulk bar, and the control is sent with the run", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(tile(page, "Control", "c1")).toBeVisible();

  // Keyboard path for drag reorder: Alt+Down moves a stack to the next condition, Alt+Up back.
  await tile(page, "Control", "c1").focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(tile(page, "Treated", "c1")).toBeFocused();
  await expect(condition(page, "Treated").getByText("3 stacks", { exact: true })).toBeVisible();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(condition(page, "Treated").locator("[data-tile] [role=button]").nth(1)).toHaveAccessibleName("c1");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(tile(page, "Control", "c1")).toBeVisible();
  await expect(condition(page, "Control").getByText("The control, 2 stacks", { exact: true })).toBeVisible();

  // Select a range, then mark both as extra fields from the bulk bar.
  await tile(page, "Treated", "t1").click();
  await tile(page, "Treated", "t2").click({ modifiers: ["Shift"] });
  const bar = page.getByRole("toolbar", { name: "Selected stacks" });
  await expect(bar.getByText("2 stacks selected")).toBeVisible();
  await bar.getByRole("button", { name: "Mark as extra field" }).click();
  await expect(condition(page, "Treated").getByText("Only two extra fields", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Extra field: t1" })).toHaveAttribute("aria-pressed", "true");

  // Move them with "Move to", then leave one out of the run.
  await bar.getByRole("button", { name: /^Move to/ }).click();
  await page.getByRole("menuitemradio", { name: "Control" }).click();
  await expect(tile(page, "Control", "t2")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await tile(page, "Control", "t2").click();
  await page.getByRole("toolbar", { name: "Selected stacks" }).getByRole("button", { name: "Leave out of the run" }).click();
  await expect(tile(page, "Control", "t2")).toHaveCount(0);
  // Undo brings it back; a stack's own corner button leaves it out in one click.
  await expect(page.getByRole("status").filter({ hasText: "t2 left out" })).toBeVisible();
  await page.getByRole("group", { name: "t2 left out" }).getByRole("button", { name: "Undo" }).click();
  await expect(tile(page, "Control", "t2")).toBeVisible();
  await tile(page, "Control", "t2").hover();
  await page.getByRole("button", { name: "Leave out t2" }).click();
  await expect(tile(page, "Control", "t2")).toHaveCount(0);

  // The quiet tag toggles one stack back into the statistics.
  await page.getByRole("button", { name: "Extra field: t1" }).click();
  await expect(page.getByRole("button", { name: "Extra field: t1" })).toHaveAttribute("aria-pressed", "false");

  // Drag a stack onto the other condition.
  await tile(page, "Control", "t1").dragTo(condition(page, "Treated").getByRole("button", { name: "Add stacks to Treated" }));
  await expect(tile(page, "Treated", "t1")).toBeVisible();

  // Making Treated the control sends it as the group's control flag.
  const sent = page.waitForRequest((r) => {
    if (!r.url().endsWith("/api/manifests/validate")) return false;
    const groups = (r.postDataJSON() as { manifest: { groups: { name: string; control?: boolean }[] } }).manifest.groups;
    return groups.find((g) => g.name === "Treated")?.control === true && !groups.some((g) => g.name === "Control" && g.control);
  });
  // the control menu is over the conditions, under the note that asks for one
  await page.getByRole("button", { name: /^Control:/ }).click();
  await page.getByRole("menuitemradio", { name: "Treated" }).click();
  await sent;
  await expect(condition(page, "Treated").getByText(/^The control, /)).toBeVisible();
});

test("a folder analysis lists the channels of the folder's stacks and runs the one tuned in Explore", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page);
  // Tune 3D network on the second channel of a two-channel stack.
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  const tuned = inspector.getByRole("combobox", { name: "Channel to measure" });
  await expect(tuned.locator("option")).toHaveCount(3); // Automatic and both channels
  const names = await tuned.locator("option").allTextContents();
  await tuned.selectOption("1");
  await inspector.getByRole("button", { name: "Set up the experiment" }).click();
  await expect(page).toHaveURL(/\/experiment$/);

  // The carried channel is shown as itself, never as "Automatic".
  const channel = side(page).getByRole("combobox", { name: "Channel to measure" });
  await expect(channel).toHaveValue("1");
  // The experiment the run reads: its stacks' channels are listed, by the names Explore gave them.
  // Set up the experiment fills from the tuned stack's dataset (its folder of condition folders), never one condition alone
  await expect(page.getByRole("heading", { level: 1, name: "Conditions" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Condition Day1" })).toBeVisible();
  await expect(channel.locator("option")).toHaveText(names);
  // the channel the run sends is the one shown, and the one tuned
  await expect(channel).toHaveValue("1");
  await expect(channel.locator("option:checked")).toHaveText(names[2]!);

  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E channel ${Date.now()}`);
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  const run = side(page).getByRole("button", { name: /^Run the/ });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  const body = (await sent).postDataJSON() as { kind: string; params: { channel?: unknown } };
  expect(body.kind).toBe("quant3d");
  expect(body.params.channel).toBe(1);
  await page.getByRole("button", { name: "Stop the run" }).click();
  await page.getByRole("group", { name: "Stop the run?" }).getByRole("button", { name: "Stop the run" }).click();
});

// Regression (r14 paper L4): Live/Dead z-stacks set up from Explore ran with the 2D shortcuts off
test("Live/Dead z-stacks set up from Explore compare their 2D shortcuts with 3D by default", async ({ page }) => {
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("combobox", { name: "Change analysis" }).selectOption("viability");
  await inspector.getByRole("button", { name: "Set up the experiment" }).click();
  await expect(page).toHaveURL(/\/experiment$/);
  await expect(page.getByRole("region", { name: "Condition Day1" })).toBeVisible();
  await expect(side(page).getByRole("switch", { name: /^Compare 2D shortcuts with 3D/ })).toBeChecked({ timeout: 15_000 });
  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E shortcuts ${Date.now()}`);
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  const run = side(page).getByRole("button", { name: /^Run the/ });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  // no channel name says which is live and which dead: Run asks, at the run's guess (r15 ood L22)
  await page.getByRole("button", { name: "Use these channels" }).click();
  const body = (await sent).postDataJSON() as { kind: string; manifest: Record<string, unknown> };
  expect(body.kind).toBe("viability");
  expect(body.manifest.shortcuts_2d).toBe(true);
  expect([body.manifest.live_channel, body.manifest.dead_channel]).toEqual([0, 1]);
  await page.getByRole("button", { name: "Stop the run" }).click();
  await page.getByRole("group", { name: "Stop the run?" }).getByRole("button", { name: "Stop the run" }).click();
});

test("a folder analysis chosen in Experiment runs on its conditions: its control, and never a stack left out", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(tile(page, "Treated", "t2")).toBeVisible();
  await tile(page, "Treated", "t2").hover();
  await page.getByRole("button", { name: "Leave out t2" }).click();
  // a stack left out stays listed, and can be put back however long ago it went
  const leftOut = page.getByRole("region", { name: /^Left out of the run/ });
  await expect(leftOut.getByRole("listitem")).toHaveText(/t2\s*from Treated/);
  await leftOut.getByRole("button", { name: "Put back t2 in Treated" }).click();
  await expect(tile(page, "Treated", "t2")).toBeVisible();
  await expect(leftOut).toHaveCount(0);
  await tile(page, "Treated", "t2").hover();
  await page.getByRole("button", { name: "Leave out t2" }).click();

  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  // the conditions, the control and the left-out stack survive the switch
  await expect(page.getByRole("heading", { level: 1, name: "Conditions" })).toBeVisible();
  await expect(tile(page, "Control", "c1")).toBeVisible();
  await expect(leftOut).toBeVisible();

  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E grouped ${Date.now()}`);
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  const body = (await sent).postDataJSON() as { kind: string; groups: { name: string; control?: boolean; stacks: { path: string }[] }[]; left_out: string[] };
  expect(body.kind).toBe("quant3d");
  expect(body.groups.map((g) => [g.name, g.control ?? false, g.stacks.map((s) => path.basename(s.path))])).toEqual([
    ["Control", true, ["c1.tif", "c2.tif"]],
    ["Treated", false, ["t1.tif"]],
  ]);
  expect(body.left_out.map((p) => path.basename(p))).toEqual(["t2.tif"]);
  await page.getByRole("button", { name: "Stop the run" }).click();
  await page.getByRole("group", { name: "Stop the run?" }).getByRole("button", { name: "Stop the run" }).click();
});

// a tile shows a short caption ("1" for "Control 1" in Control) over its label field: the field's own text stays hidden,
// in the compact layout of a short window as in the full one, or both are drawn over each other
for (const viewport of [
  { width: 1280, height: 800 },
  { width: 1680, height: 1050 },
]) {
  test(`each tile's label is drawn once at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "named"))}`);
    const field = condition(page, "Control").getByRole("textbox", { name: "Label for Control 1.tif" });
    await expect(field).toHaveValue("Control 1");
    // the caption is the field's sibling, drawn over it
    const caption = field.locator("xpath=following-sibling::span[1]");
    await expect(caption).toHaveText("1");
    await expect(caption).toBeVisible();
    await expect(field).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    // while edited, the whole label shows and the caption is gone
    await field.focus();
    await expect(caption).toHaveCount(0);
    await expect(field).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
  });
}

// long labels that differ only at their end are cut by the px their caption draws, in every engine: WebKit leaves the
// computed `font` shorthand empty, which once measured every label in a 10 px font so none was cut (r13 walk-3 H1)
test("long tile labels are cut apart by the width their caption draws at 1680×1050", async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 1050 });
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "named"))}`);
  // the words both share at their start go first (r14 paper L18); what is left is still too long, and is cut
  const long = "replicate sample with a long name";
  for (const n of [1, 2]) {
    const field = condition(page, "Control").getByRole("textbox", { name: `Label for Control ${n}.tif` });
    await field.fill(`Gel ${n === 1 ? "first" : "second"} ${long} (${n})`);
    await field.blur();
  }
  const texts: string[] = [];
  for (const n of [1, 2]) {
    const field = condition(page, "Control").getByRole("textbox", { name: `Label for Control ${n}.tif` });
    const caption = field.locator("xpath=following-sibling::span[1]");
    await expect(caption).toBeVisible();
    await expect(caption).toHaveText(new RegExp(`^${n === 1 ? "first" : "second"}.*…`));
    // drawn within its field, so the box's own ellipsis never cuts it again
    expect(await caption.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    texts.push((await caption.textContent())!);
  }
  expect(texts[0]).not.toBe(texts[1]);
});

// the Run name field is in view on opening a filled experiment at 1280×800, whatever the footer holds (r13 walk-3 L-a)
test("the Run name field is in view without scrolling at 1280×800", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, experimentFolder());
  await expect(side(page).getByText("Ready to run.")).toBeVisible();
  await expect(side(page).getByRole("textbox", { name: "Run name" })).toBeInViewport({ ratio: 1 });
});

// at 1024×640 the notebook scrolls as one, so no footer leaves the settings and Output a strip to scroll in: Save in
// comes into full view, the notes read whole, and Run follows them (r13 desktop X5)
test("the notebook column scrolls as one at 1024×640: Save in, every note and Run come into view", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "twelve"))}`);
  const notes = side(page).getByRole("region", { name: "Run notes" });
  await expect(notes).toContainText("can be measured either", { timeout: 30_000 });
  // the notes are read whole: their region does not scroll within the column
  await expect.poll(() => notes.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  // each scrolled to again while late notes still move it down the column
  for (const target of [side(page).getByRole("radiogroup", { name: "Save results in" }), side(page).getByRole("button", { name: "Run the experiment" })]) {
    await expect(async () => {
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport({ ratio: 1, timeout: 1_000 });
    }).toPass();
  }
});

// the Output section's "Save in" names the runs folder in full and fits the notebook column, at both sizes
for (const viewport of [
  { width: 1280, height: 800 },
  { width: 1680, height: 1050 },
]) {
  test(`Save in names the runs folder and fits its column at ${viewport.width}×${viewport.height}`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "named"))}`);
    const saveIn = page.getByRole("radiogroup", { name: "Save results in" });
    await saveIn.scrollIntoViewIfNeeded();
    await expect(saveIn.getByRole("radio", { name: "FluoroStats runs" })).toBeVisible();
    const output = page.locator("section", { has: page.getByRole("heading", { name: "Output" }) });
    const [box, column] = [await saveIn.boundingBox(), await output.boundingBox()];
    expect(box!.x + box!.width).toBeLessThanOrEqual(column!.x + column!.width);
    expect(await output.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // in view at the column's end, above the footer and its notes, once the checks are done
    await expect(page.getByText("Checking the experiment…")).toHaveCount(0);
    // scrolled to again while the notes, shown once the check is final, still grow the footer
    await expect(async () => {
      await saveIn.scrollIntoViewIfNeeded();
      await expect(saveIn).toBeInViewport({ ratio: 1, timeout: 1_000 });
    }).toPass();
    await page.screenshot({ path: info.outputPath(`save-in-${viewport.width}.png`) });
  });
}
