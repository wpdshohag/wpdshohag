import { expect, test } from "@playwright/test";
import { click, openShop } from "./helpers";

test("a visitor tries the khata, sees today's prices and starts an account", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("আপনি বিক্রি করুন।বাকি হিসাব Khatapati-র।");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // The market: every shop has its picture, and on a computer the one that is pressed opens.
  const market = page.getByRole("list", { name: "আপনার দোকানটা কেমন?" });
  await expect(market.locator("img")).toHaveCount(6);
  await expect(page.getByLabel("নমুনা দোকান").first()).toContainText("৳৪৩৬");
  if (info.project.name !== "phone") await market.getByRole("button", { name: "মোবাইল ও ইলেকট্রনিকস" }).click();
  await market.getByText("প্রতিটি সেটের IMEI").scrollIntoViewIfNeeded();
  await expect(market.getByText("প্রতিটি সেটের IMEI")).toBeVisible();
  await expect.poll(() => market.locator("img").evaluateAll((all) => (all as HTMLImageElement[]).filter((image) => image.complete && !image.naturalWidth).length)).toBe(0);

  // 2 kg of rice and 4 eggs are on the bill: 200 taka, of which 17 is profit.
  const book = page.getByRole("region", { name: "আজকের খাতা" });
  await click(page, "রহিমার বাকিতে লিখুন");
  await expect(book).toContainText("৳৮৫০");
  await expect(book).toContainText("৳৬২৭");
  await expect(book).toContainText("৳৭,২৮০"); // Selling on credit brings no cash.
  await expect(page.getByRole("button", { name: "নগদে বিক্রি" })).toBeDisabled();
  await click(page, "তেল যোগ করুন");
  await click(page, "নগদে বিক্রি");
  await expect(book).toContainText("৳৭,৪৭০");
  await expect(book).toContainText("৳৬৩৯");

  await click(page, "একটা বিক্রি করুন");
  await expect(page.getByText("২টি অপেক্ষায়")).toBeVisible();
  await page.getByRole("switch", { name: "ইন্টারনেট" }).click();
  await expect(page.getByText("সব খাতায় উঠেছে")).toBeVisible();

  await expect(page.locator("#price")).toContainText("৳১৯৯");
  await expect(page.getByRole("main").getByRole("link", { name: "Android অ্যাপ নামান" })).toHaveAttribute("href", "/khatapati.apk");
  await click(page, "English");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("You do the selling.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("main").getByRole("link", { name: "Start free" }).first().click();
  await expect(page).toHaveURL(/signup/);
});

test("someone with a shop gets the shop at the front address, and can still open the front page", async ({ page }, info) => {
  await openShop(page, info.project.name === "phone" ? "01755000051" : "01755000052", "রহিম মিয়া");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "শুরু করতে তিনটি কাজ" })).toBeVisible();
  await expect(page.getByText("দোকানের একটা দিন")).toHaveCount(0);
  await page.goto("/welcome");
  await page.getByRole("main").getByRole("link", { name: "আমার দোকান খুলুন" }).first().click();
  await expect(page.getByRole("heading", { name: "শুরু করতে তিনটি কাজ" })).toBeVisible();

  // An expired sign-in on a known device goes to the login, not to the front page.
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page).toHaveURL(/login/);
});

test("the page asks for its font early and never draws text in another font first", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="preload"][as="font"]')).toHaveCount(2);
  const shown = () => page.evaluate(() => [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.display));
  await expect.poll(shown).toEqual(["block", "block"]);
});
