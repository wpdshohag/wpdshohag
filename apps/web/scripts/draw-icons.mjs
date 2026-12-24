/** Draws the app icons from public/icon.svg, for the web app and the Android app. Run by hand after a change to the logo. */
import { chromium } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const open = join(import.meta.dirname, "../public");
const android = join(import.meta.dirname, "../../android/app/src/main/res/drawable-nodpi/logo.png");
const svg = readFileSync(join(open, "icon.svg"), "utf8");
const brand = svg.match(/fill="(#[0-9a-f]{6})"/)[1];

const browser = await chromium.launch();
/** A maskable icon fills its square, and keeps the drawing in the middle that every phone shows. */
async function draw(name, size, maskable) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0;height:100vh;display:grid;place-items:center;${maskable ? `background:${brand}` : ""}}svg{width:${maskable ? 75 : 100}%}</style>${svg}`);
  await page.screenshot({ path: join(open, name), omitBackground: !maskable });
  await page.close();
}
await draw("icon-192.png", 192, false);
await draw("icon-512.png", 512, false);
await draw("icon-maskable.png", 512, true);
await browser.close();
copyFileSync(join(open, "icon-maskable.png"), android);
