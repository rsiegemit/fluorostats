// Focus never falls to the page (WCAG 2.4.3). The Experiment screen is drawn anew while its first stack decides the analysis
// (a fill's "Reading…" holds the settings back, so none is shown that would then switch); a control the keyboard is on when that
// happens is drawn again under the same id, and has the focus back, never left on the heading the rescue chose.

import path from "node:path";
import { dataRoot, expect, login, test, violations } from "./fixtures";

test("focus on a setting survives the stacks arriving: the same control has it once the screen is drawn again", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  const channel = side.getByRole("combobox", { name: "Signal channel" });
  // as early as the control exists: before the stacks have been read
  await channel.focus();
  await expect(side.getByText("Ready to run.")).toBeVisible();
  await expect(channel).toBeFocused();
  // and the screen is as it was: the settings still there, nothing to flag
  await expect(side.getByRole("combobox", { name: "Sample surface" })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
