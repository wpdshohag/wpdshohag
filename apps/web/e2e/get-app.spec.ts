import { devices, expect, test } from "@playwright/test";
import { openShop } from "./helpers";

const offer = "অ্যাপ নামান";

test("the front page gives the app at the top", async ({ page }, info) => {
  await page.goto("/welcome");
  const button = page.getByRole("banner").getByRole("link", { name: offer });
  await expect(button).toBeInViewport();
  // A page that is too wide widens innerWidth on a phone, but not clientWidth.
  const spare = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (info.project.name === "phone") for (const width of [320, 360]) { await page.setViewportSize({ width, height: 720 }); expect(await spare()).toBeLessThanOrEqual(0); }
  if (info.project.name === "phone") {
    // The test server has no APK, so only the start of the download and its name are checked.
    await expect(button).toHaveAttribute("href", "/khatapati.apk");
    await button.click();
    await expect(page.getByRole("dialog", { name: "অ্যাপ নামছে" })).toContainText("Install");
    return;
  }
  await button.click();
  const sheet = page.getByRole("dialog", { name: "ফোনে Khatapati অ্যাপ বসান" });
  await expect(sheet.getByRole("img", { name: "অ্যাপের QR কোড" }).locator("path")).toHaveCount(1);
  await expect(sheet.getByRole("link", { name: "এই কম্পিউটারে APK ফাইল নামান" })).toHaveAttribute("href", "/khatapati.apk");
  await page.getByRole("button", { name: "বন্ধ করুন" }).click();
  await expect(sheet).toHaveCount(0);
});

test("the address in the code opens the offer on a phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "Only a phone reads the code.");
  await page.goto("/welcome#app");
  const sheet = page.getByRole("dialog", { name: "ফোনে Khatapati অ্যাপ বসান" });
  await expect(sheet.getByRole("link", { name: offer })).toHaveAttribute("href", "/khatapati.apk");
  await page.getByRole("button", { name: "বন্ধ করুন" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/welcome$/);
});

test("the shop's first page gives the app at the top right, the installed app does not", async ({ page }, info) => {
  await openShop(page, info.project.name === "phone" ? "01755000091" : "01755000092", "রহিম মিয়া");
  await page.goto("/");
  const button = page.getByRole("link", { name: offer });
  await expect(button).toBeInViewport();
  await page.goto("/products");
  await expect(page.getByRole("heading", { name: "পণ্য ও স্টক" })).toBeVisible();
  await expect(button).toHaveCount(info.project.name === "phone" ? 0 : 1);

  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "শুরু করতে তিনটি কাজ" })).toBeVisible();
  await expect(button).toHaveCount(0);
});

test("an iPhone is shown the way to its Home Screen and gets no APK", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "Only for a phone.");
  const { userAgent, viewport, isMobile, hasTouch } = devices["iPhone 14"];
  const context = await browser.newContext({ userAgent, viewport, isMobile, hasTouch, locale: "bn-BD" });
  const page = await context.newPage();
  await page.goto("/welcome");
  let downloads = 0;
  page.on("download", () => { downloads++; });
  await page.getByRole("banner").getByRole("link", { name: offer }).click();
  await expect(page.getByRole("dialog", { name: "iPhone-এ Khatapati বসান" })).toContainText("Add to Home Screen");
  expect(downloads).toBe(0);
  await context.close();
});
