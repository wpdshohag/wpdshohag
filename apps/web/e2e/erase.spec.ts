import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

/** The platform erases a shop that was made for this test. */
test("a shop is erased only after it is blocked and its name is typed", async ({ page, browser, isMobile }) => {
  const problems: string[] = [];
  const mark = isMobile ? "51" : "52";
  const name = `মুছব ${mark}`;
  await openShop(page, `017990000${mark}`, `মালিক ${mark}`);
  await call(page, "PATCH", "shop", { name });

  const office = await browser.newContext({ locale: "bn-BD", timezoneId: "Asia/Dhaka", baseURL: "http://127.0.0.1:8100", viewport: page.viewportSize() });
  const admin = await office.newPage();
  admin.on("pageerror", (error) => problems.push(error.message));
  await admin.goto("/admin");
  await field(admin, "ইমেইল").fill("admin@example.test");
  await field(admin, "পাসওয়ার্ড").fill("admin-e2e-2026");
  await click(admin, "সাইন ইন");
  await expect(admin.getByRole("heading", { name: "সারসংক্ষেপ" })).toBeVisible();
  await admin.goto("/admin/shops");
  await admin.getByRole("link", { name: new RegExp(name) }).click();

  // A shop that is open cannot be erased.
  const open = admin.getByRole("button", { name: "দোকানটি মুছে ফেলুন" });
  await expect(open).toBeDisabled();
  await click(admin, "দোকান বন্ধ করুন");
  const dialog = admin.getByRole("dialog");
  await field(admin, "কারণ").fill("পরীক্ষা");
  await dialog.getByRole("button", { name: "দোকান বন্ধ করুন" }).click();
  await expect(dialog).toBeHidden();

  await open.click();
  const erase = dialog.getByRole("button", { name: "চিরতরে মুছে ফেলুন" });
  await field(admin, "কেন মুছছেন").fill("পরীক্ষা শেষ");
  await field(admin, "আপনার অ্যাডমিন পাসওয়ার্ড").fill("wrong-password");
  await field(admin, /^দোকানের নাম লিখুন/).fill("মুছব");
  await expect(erase).toBeDisabled();
  await field(admin, /^দোকানের নাম লিখুন/).fill(` ${name} `);
  expect(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await erase.click();
  await expect(dialog).toContainText("পাসওয়ার্ড ভুল");
  await field(admin, "আপনার অ্যাডমিন পাসওয়ার্ড").fill("admin-e2e-2026");
  await erase.click();
  await expect(admin).toHaveURL(/\/admin\/shops$/);
  await expect(admin.getByRole("heading", { name: "দোকান", exact: true })).toBeVisible();
  await expect(admin.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
  await admin.goto("/admin/activity");
  await expect(admin.getByRole("listitem").filter({ hasText: "দোকান চিরতরে মুছেছেন" }).filter({ hasText: name })).toHaveCount(1);

  // The owner can still sign in, and is asked to open a new shop.
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await office.close();
  expect(problems).toEqual([]);
});
