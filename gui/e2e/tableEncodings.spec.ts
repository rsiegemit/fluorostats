// A table Excel saves as UTF-16 (CSV or "Unicode text", its byte-order mark first) opens on the table page as its
// UTF-8 twin would; a file of binary data says it could not be read as a table and offers nothing (r15 paper G5).

import { expect, test } from "@playwright/test";
import { realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { login } from "./fixtures";
import { E2E_BASE } from "./env";

/** A table in the work folder (readable too), so no data folder listing changes under the other specs. */
function written(name: string, bytes: Buffer): string {
  const file = path.join(realpathSync(path.join(E2E_BASE, "work")), `${Date.now()} ${name}`);
  writeFileSync(file, bytes);
  return file;
}

const utf16 = (text: string, bigEndian: boolean): Buffer => {
  const le = Buffer.from(text, "utf16le");
  if (bigEndian) le.swap16();
  return Buffer.concat([Buffer.from(bigEndian ? [0xfe, 0xff] : [0xff, 0xfe]), le]);
};

for (const [label, sep, bigEndian] of [
  ["UTF-16LE comma", ",", false],
  ["UTF-16BE tab", "\t", true],
] as const) {
  test(`a ${label} table opens with its columns and values`, async ({ page }) => {
    const rows = [["Gruppe", "Fläche [µm²]"], ...["Kontrolle", "Kontrolle", "Behandelt", "Behandelt", "Spät", "Spät"].map((g, i) => [g, (10 + i * 1.5).toFixed(1)])];
    const file = written(`excel ${bigEndian ? "be" : "le"}.csv`, utf16(`${rows.map((r) => r.join(sep)).join("\r\n")}\r\n`, bigEndian));
    await login(page, `/results?tablePath=${encodeURIComponent(file)}`);
    const opened = page.getByRole("region", { name: path.basename(file) });
    await expect(opened.getByText("6 rows and 2 columns")).toBeVisible();
    await expect(opened.getByRole("columnheader", { name: "Fläche [µm²]" })).toBeVisible();
    await expect(opened.getByRole("cell", { name: "Kontrolle" }).first()).toBeVisible();
    await expect(opened.getByRole("cell", { name: "11.5" })).toBeVisible();
    await expect(opened.getByRole("button", { name: "Compare conditions…" })).toBeEnabled();
  });
}

test("a file of binary data named .csv says it could not be read as a table and offers nothing", async ({ page }) => {
  const file = written("corrupt.csv", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]));
  await login(page, `/results?tablePath=${encodeURIComponent(file)}`);
  const opened = page.getByRole("region", { name: path.basename(file) });
  await expect(opened.getByText(`${path.basename(file)} could not be read as a table: it is not text`)).toBeVisible();
  await expect(opened.getByRole("button", { name: "Compare conditions…" })).toBeDisabled();
  await expect(opened.getByRole("button", { name: "Add another table's columns…" })).toBeDisabled();
});
