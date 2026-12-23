import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { click, openShop } from "./helpers";

const app = join(__dirname, "../../api/public/app");
const files = ["sw.js", ...readdirSync(app, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".html"))].map((name) => join(app, name));
const originals = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
const current = originals.get(files[0])!.match(/const VERSION = "(\w+)"/)![1];

/** Puts a new version on the server, as a deploy does. */
const publish = (version: string) => originals.forEach((text, file) => writeFileSync(file, text.replaceAll(current, version)));
test.afterEach(() => publish(current));

const version = (page: Page) => page.evaluate(() => document.documentElement.dataset.version);
const kept = (page: Page, name: string) => expect.poll(() => page.evaluate((n) => navigator.serviceWorker.getRegistration().then(async (r) => !!r?.active && !r.installing && caches.has(`dokanos-${n}`)), name), { timeout: 20_000 }).toBe(true);
const online = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event("online")); });

test("an open page moves to a new version by itself, but never while a bill is open", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000071" : "01799000072", "করিম");
  await page.goto("/pos");
  await kept(page, current);

  // Nothing was touched, so the page changes on its own.
  publish("aaaaaaaaaaaaaaaa");
  await online(page);
  await expect.poll(() => version(page).catch(() => ""), { timeout: 30_000 }).toBe("aaaaaaaaaaaaaaaa");
  await expect(page.getByText("অ্যাপ নতুন ভার্সনে আপডেট হয়েছে")).toBeVisible();

  // With goods on the bill it waits.
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await tile.click();
  publish("bbbbbbbbbbbbbbbb");
  await online(page);
  await kept(page, "bbbbbbbbbbbbbbbb");
  await page.waitForTimeout(8_000);
  expect(await version(page)).toBe("aaaaaaaaaaaaaaaa");

  // The finished sale is kept, and the till changes before the next one.
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await expect(page.getByRole("link", { name: "রসিদ দেখুন" })).toBeVisible();
  await page.waitForTimeout(6_000);
  expect(await version(page)).toBe("aaaaaaaaaaaaaaaa");
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("মিনিকেট চাল");
  await expect.poll(() => version(page).catch(() => ""), { timeout: 15_000 }).toBe("bbbbbbbbbbbbbbbb");
  await expect(page.getByRole("article")).toContainText("মিনিকেট চাল");
});
