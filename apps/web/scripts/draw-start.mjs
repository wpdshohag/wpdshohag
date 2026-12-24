/** Draws the opening pictures for iPhones: the white mark on the brand colour, as the Android app opens. Run by hand. */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { iphones, startColor } from "../lib/startup-images.ts";

const folder = join(import.meta.dirname, "../public/start");
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
for (const [width, height, density] of iphones) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${startColor}"><svg width="104" height="104" viewBox="0 0 28 28"><path d="M3 3h18.5L25 6.5V25H3z" fill="#fff"/><path d="M9 3v22" stroke="${startColor}" stroke-width="1.5"/><path d="M12.5 10H21M12.5 15H21M12.5 20h5" stroke="${startColor}" stroke-width="2"/></svg>`);
  await page.screenshot({ path: join(folder, `${width * density}x${height * density}.png`) });
  await page.close();
}
await browser.close();
