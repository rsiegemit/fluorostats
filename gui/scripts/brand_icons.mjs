// Regenerates the desktop app's icon set from the brand sources in gui/public/brand.
//
//   cd gui && node scripts/brand_icons.mjs [out-dir]     (default: ../brand/app-icon)
//
// 1. Renders app-icon.svg (the logo's mark on a rounded tile of its ground, macOS Big Sur
//    grid: an 824 px tile in a 1024 px canvas) to the 1024 px master and a 512 px copy, with
//    the Chromium Playwright already installs, so the PNGs match what a browser draws.
// 2. Runs the Tauri CLI's `icon` command on the master for the files tauri.conf.json lists
//    (set TAURI_CLI to a tauri binary to use a local one; otherwise npx fetches 2.13.0).
// 3. Replaces the 16 and 32 px images with the hand-tuned small mark (app-icon-16.svg and
//    favicon.svg), since the full droplet field turns to mush there: 32x32.png, icon.ico and,
//    on macOS, icon.icns (rebuilt with iconutil from per-size renders of the vectors).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const GUI = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = join(GUI, "public", "brand");
const OUT = resolve(process.argv[2] ?? join(GUI, "..", "brand", "app-icon"));
const MASTER = join(BRAND, "app-icon.svg");
const SMALL = { 16: join(BRAND, "app-icon-16.svg"), 32: join(GUI, "public", "favicon.svg") };

/** Each [svg, size, png] drawn at size × size on a transparent ground. */
async function render(jobs) {
  const browser = await chromium.launch();
  try {
    for (const [svg, size, png] of jobs) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      const data = readFileSync(svg).toString("base64");
      await page.setContent(`<body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${data}" width="${size}" height="${size}" style="display:block"></body>`);
      await page.locator("img").evaluate((img) => img.decode());
      await page.screenshot({ path: png, omitBackground: true });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

/** The source for an icon of `size` px: the small mark at 16 and 32, the full mark above. */
const sourceFor = (size) => SMALL[size] ?? MASTER;

/** A .ico holding PNG images (Windows Vista and later read PNG entries). */
function writeIco(path, entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(([size, png], i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  writeFileSync(path, Buffer.concat([header, ...entries.map(([, png]) => png)]));
}

function tauriIcon(master) {
  const local = process.env.TAURI_CLI;
  const [cmd, args] = local ? [local, []] : ["npx", ["--yes", "@tauri-apps/cli@2.13.0"]];
  execFileSync(cmd, [...args, "icon", master, "-o", OUT], { stdio: "inherit" });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "fluorostats-icons-"));
  try {
    const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
    await render(sizes.map((n) => [sourceFor(n), n, join(work, `${n}.png`)]));
    const png = (n) => readFileSync(join(work, `${n}.png`));
    writeFileSync(join(OUT, "app-icon-1024.png"), png(1024));
    writeFileSync(join(OUT, "app-icon-512.png"), png(512));

    tauriIcon(join(OUT, "app-icon-1024.png"));
    // the desktop app only: the mobile sets the CLI also writes are not shipped
    for (const mobile of ["android", "ios"]) rmSync(join(OUT, mobile), { recursive: true, force: true });

    writeFileSync(join(OUT, "32x32.png"), png(32));
    writeIco(join(OUT, "icon.ico"), [16, 24, 32, 48, 64, 256].map((n) => [n, png(n)]));
    if (process.platform === "darwin") {
      const set = join(work, "icon.iconset");
      mkdirSync(set);
      for (const n of [16, 32, 128, 256, 512]) {
        writeFileSync(join(set, `icon_${n}x${n}.png`), png(n));
        writeFileSync(join(set, `icon_${n}x${n}@2x.png`), png(2 * n));
      }
      execFileSync("iconutil", ["-c", "icns", set, "-o", join(OUT, "icon.icns")], { stdio: "inherit" });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
