// Long names in the library drawer and the stack rail (r37 desktop-window F5): the rail wraps a name at its parts and never
// hyphenates inside a word, a crumb of the drawer's path keeps a readable width and never lies under the next, and a file name
// that is cut keeps its extension.

import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { asDesktopApp, opened } from "./desktopHost";
import { dataRoot, expect, fileRow, libraryList, test } from "./fixtures";
import { TOKEN } from "./env";

const TABLES = [
  "summary_region_overall_all_stacks.csv",
  "summary_region_overall_per_stack_stats.csv",
  "confirmation_of_the_summary_per_tube_level.csv",
  "heterogeneity_of_the_summary_per_tube.csv",
  "summary_region_all_stacks_spatial_gini.csv",
  "outlier_flags.csv",
];
// (the double spaces and the "(1)" are a real file's: its two parts meet at a space, and its end is the widest the name keeps)
const STACKS = ["permeability_dextran_final.tif", "image-final_0000.tif", "middle_of_the_name_0001.tif", "Dextran fluorescence.tif", "Sample A  no fluoro (1).tif", "outlier_flags.tif"];

/** Folders of long names in the data (a path four deep, tables, stacks), taken away again once `body` is done and the page has left them. */
async function withLongNames(page: Page, tag: string, body: (tables: string, stacks: string) => Promise<void>): Promise<void> {
  const base = path.join(dataRoot(), `Long names ${tag} ${randomUUID().slice(0, 8)}`);
  const tables = path.join(base, "A study folder with a long name", "Dextran penetration with depth", "Condition with a rather long name", "tables");
  const stacks = path.join(base, "Permeability of the hydrogel");
  mkdirSync(tables, { recursive: true });
  mkdirSync(stacks, { recursive: true });
  for (const name of TABLES) writeFileSync(path.join(tables, name), "a,b\n1,2\n");
  for (const name of STACKS) copyFileSync(path.join(dataRoot(), "experiment", "Control", "c1.tif"), path.join(stacks, name));
  try {
    await body(tables, stacks);
  } finally {
    await page.goto("about:blank");
    rmSync(base, { recursive: true, force: true });
  }
}

/** The desktop window with `folder` handed over, as Finder's Open With does. */
async function openedFolder(page: Page, folder: string): Promise<void> {
  await asDesktopApp(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await opened(page, folder);
}

test("a long path and long file names in the drawer keep their crumbs apart and their extensions (r37 desktop-window F5)", async ({ page }, info) => {
  await withLongNames(page, info.project.name, async (tables) => {
    await openedFolder(page, tables);
    const library = page.getByRole("dialog", { name: "Library" });
    const trail = library.getByRole("navigation", { name: "Folder path" });
    const crumbs = trail.getByRole("button");
    await expect(crumbs.first()).toBeVisible();

    // a path of more than three folders folds the ones between its first and last two into one "…", its tooltip naming them (r38 app-real F5)
    const fold = trail.getByRole("button", { name: /^Show the folders between/ });
    await expect(fold).toHaveText("…");
    await expect(fold).toHaveAttribute("title", /^Long names .* \/ A study folder with a long name$/);
    const items = trail.locator("[class*=crumbBtn], [class*=here]");
    const boxes = await items.evaluateAll((els) => els.map((e) => ({ left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right })));
    expect(boxes.length).toBe(4);
    // none lies over its neighbour, and each of the last two (names of 30 letters and more) keeps room for 14 and more
    for (const [i, b] of boxes.entries()) {
      if (i > 0) expect(b.left, `crumb ${i} starts after crumb ${i - 1}`).toBeGreaterThanOrEqual(boxes[i - 1]!.right - 0.5);
      if (i >= 2) expect(b.right - b.left, `crumb ${i} is readable`).toBeGreaterThanOrEqual(90);
    }
    // pressing the fold shows the whole path
    await fold.click();
    await expect(trail.getByRole("button", { name: "Dextran penetration with depth" })).toBeVisible();
    await expect(fold).toHaveCount(0);

    // a cut file name keeps what follows its last dot: its tail is whole where the head, not the tail, gave way. A tail
    // box even a fraction of a pixel narrower than its text shows an ellipsis ("all_stacks.c…"): scrollWidth is whole pixels, so the text's own width is read
    const tails = library.locator("[class*=nameTail]");
    await expect(tails).toHaveCount(TABLES.filter((n) => n.length > 14).length);
    const cut = await tails.evaluateAll((els) =>
      els.flatMap((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return e.getBoundingClientRect().width < range.getBoundingClientRect().width ? [e.textContent] : [];
      }),
    );
    expect(cut, "tails cut short").toEqual([]);
    for (const text of await tails.allTextContents()) expect(text, "tail keeps its extension").toMatch(/\.csv$/);
  });
});

test("a long stack name keeps its extension in the narrow name column beside its picture, and a name that fits has no gap in its middle (r38 app-real F5, N2)", async ({ page }, info) => {
  await withLongNames(page, info.project.name, async (_tables, stacks) => {
    // the folder holding both, opened as a folder of folders: its drawer lists the one of stacks
    await openedFolder(page, path.dirname(stacks));
    const folder = path.basename(stacks);
    await fileRow(libraryList(page, path.basename(path.dirname(stacks))), folder).dblclick();
    const heads = libraryList(page, folder).locator("[class*=nameHead]");
    await expect(heads.first()).toBeVisible();
    // each name's two parts, measured by their text: a part's box wider than its text is a gap, one narrower is a cut
    const rows = await heads.evaluateAll((els) =>
      els.map((head) => {
        const tail = head.nextElementSibling as HTMLElement;
        const text = (el: Element) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().width;
        };
        return {
          name: `${head.textContent}${tail.textContent}`,
          headCut: head.scrollWidth > head.clientWidth,
          headGap: head.getBoundingClientRect().width - text(head),
          tailCut: text(tail) - tail.getBoundingClientRect().width,
          column: head.parentElement!.getBoundingClientRect().width,
        };
      }),
    );
    expect(rows.length).toBe(STACKS.length);
    for (const r of rows) {
      expect(r.tailCut, `${r.name}: its end is cut`).toBeLessThanOrEqual(0.5);
      if (!r.headCut) expect(r.headGap, `${r.name}: a gap where its two parts meet`).toBeLessThanOrEqual(0.5);
    }
  });
});

test("the rail wraps a name at its parts and never hyphenates inside a word (r37 desktop-window F5)", async ({ page }, info) => {
  await withLongNames(page, info.project.name, async (_tables, stacks) => {
    await openedFolder(page, stacks);
    const rail = page.getByRole("complementary", { name: "Stacks" });
    await expect(rail.getByRole("button", { name: /image-final_0000/ })).toBeVisible();
    // no hyphenation of any kind: the folder's name and every label
    const hyphens = await rail.locator("[class*=label], [class*=folder]").evaluateAll((els) => els.map((e) => getComputedStyle(e).hyphens));
    expect(hyphens.length).toBeGreaterThan(4);
    expect(hyphens.filter((h) => h === "auto")).toEqual([]);
    // a label whose parts fit wraps between them: no line ends inside a part
    const label = rail.locator("[class*=label]", { hasText: "image-final_0000" });
    // (a letter starts a line where it lies left of the one before it: WebKit gives the first letter after a break opportunity the rect's top of the line above)
    const lines = await label.evaluate((el) => {
      const range = document.createRange();
      const text = el.firstChild as Text;
      const lines: string[] = [""];
      let before = -Infinity;
      for (const [i, letter] of [...text.data].entries()) {
        if (letter === String.fromCharCode(0x200b)) continue;
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const left = range.getBoundingClientRect().left;
        if (left < before) lines.push("");
        lines[lines.length - 1] += letter;
        before = left;
      }
      return lines;
    });
    expect(lines.join("|")).toMatch(/^(image-\|final_0000|image-final_\|0000|image-final_0000)$/);

    // the dataset's heading: a word of 12 letters is whole in the rail's width, never broken ("permabilit" / "y", r38 app-real F5)
    const heading = await rail.locator("[class*=folder]").evaluate((el) => {
      const range = document.createRange();
      const text = el.firstChild as Text;
      const lines: string[] = [""];
      let before = -Infinity;
      for (const [i, letter] of [...text.data].entries()) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const left = range.getBoundingClientRect().left;
        if (left < before) lines.push("");
        lines[lines.length - 1] += letter;
        before = left;
      }
      return lines.map((l) => l.replace(new RegExp(String.fromCharCode(0x200b), "g"), "").trim());
    });
    expect(heading.join(" ")).toBe("Permeability of the hydrogel");
    expect(heading.every((line) => line.split(" ").every((word) => ["Permeability", "of", "the", "hydrogel"].includes(word)))).toBe(true);
  });
});
