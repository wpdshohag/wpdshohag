/** Draws the opening pictures for iPhones: the mark on white, as the Android app opens. Run by hand. */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { iphones, startColor } from "../lib/startup-images.ts";

const folder = join(import.meta.dirname, "../public/start");
mkdirSync(folder, { recursive: true });
const svg = readFileSync(join(import.meta.dirname, "../public/icon.svg"), "utf8").replace("<svg ", '<svg width="190" height="190" ');
const browser = await chromium.launch();
for (const [width, height, density] of iphones) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${startColor}">${svg}`);
  await page.screenshot({ path: join(folder, `${width * density}x${height * density}.png`) });
  await page.close();
}
await browser.close();
