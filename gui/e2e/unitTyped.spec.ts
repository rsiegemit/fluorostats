// A number typed with its unit into a size that has one unit only (Live/Dead's background correction radius, in µm): what the row
// cannot take is refused with the reason in the track's place, the value kept, never thrown away without a word.

import { expect, login, openSettingGroups, openStack, test, violations } from "./fixtures";

test("a word that is no unit of the radius is refused with why, and entering the box again takes the sentence back", async ({ page }) => {
  test.setTimeout(90_000);
  // a window whose list is shorter than the settings above and below the radius, so the row can be put at its bottom edge
  await page.setViewportSize({ width: 1280, height: 720 });
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const panel = page.getByRole("complementary", { name: "Inspector" });
  const picker = panel.getByRole("combobox", { name: "Change analysis" });
  await expect(picker).toBeVisible();
  await picker.selectOption("viability");
  await openSettingGroups(panel);
  const box = panel.getByLabel("Background correction radius value", { exact: true });
  await box.scrollIntoViewIfNeeded();
  // the row at the list's bottom edge, where its sentence would fall under the fade and the foot
  await box.evaluate((el) => {
    let list = el.parentElement!;
    while (list && !(list.scrollHeight > list.clientHeight && getComputedStyle(list).overflowY === "auto")) list = list.parentElement!;
    list.scrollTop = 0;
    list.scrollTop += el.getBoundingClientRect().bottom - (list.getBoundingClientRect().bottom - 8);
  });
  // the box is above the list's bottom edge, its track (the sentence's place) below it
  const [list, edge] = [await panel.locator("div").evaluateAll((ds) => ds.filter((d) => d.scrollHeight > d.clientHeight && getComputedStyle(d).overflowY === "auto").map((d) => d.getBoundingClientRect().bottom)), await box.boundingBox()];
  expect(edge!.y + edge!.height).toBeLessThanOrEqual(Math.max(...list));
  await expect(box).toHaveValue("Off");
  await box.fill("12 apples");
  await box.press("Enter");
  const sentence = panel.getByText("Type a number in µm", { exact: true });
  await expect(sentence).toBeVisible();
  // said to a screen reader: the box is invalid and described by the sentence; and the sentence is clear of the foot
  await expect(box).toHaveAttribute("aria-invalid", "true");
  expect((await box.getAttribute("aria-describedby"))!.split(" ")).toContain((await sentence.getAttribute("id"))!);
  // clear of the list's bottom edge and the fade over it (24 px), not half under the pinned foot
  const at = (await sentence.boundingBox())!;
  expect(at.y + at.height).toBeLessThanOrEqual(Math.max(...list) - 24 + 1);
  // the value is kept: the box reads it back (0, while it is entered; Off once left), and nothing was set
  await expect(box).toHaveValue("0");
  await expect(panel.getByRole("slider", { name: "Background correction radius" })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await box.blur();
  await expect(box).toHaveValue("Off");
  await box.focus();
  await expect(box).not.toHaveAttribute("aria-invalid");
  await expect(panel.getByText("Type a number in µm")).toHaveCount(0);
  await expect(panel.getByRole("slider", { name: "Background correction radius" })).toBeVisible();
});
