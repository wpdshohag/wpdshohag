import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

/** The platform changes several shops in one go. */
test("several shops are chosen and changed together", async ({ page, browser, isMobile }) => {
  const problems: string[] = [];
  const mark = isMobile ? "63" : "64";
  await openShop(page, `017990000${mark}`, `মালিক ${mark}`);
  await call(page, "PATCH", "shop", { name: `দলে ${mark} ক` });
  await call(page, "POST", "shops", { name: `দলে ${mark} খ`, business_type: "grocery" });

  const office = await browser.newContext({ locale: "bn-BD", timezoneId: "Asia/Dhaka", baseURL: "http://127.0.0.1:8100", viewport: page.viewportSize() });
  const admin = await office.newPage();
  admin.on("pageerror", (error) => problems.push(error.message));
  await admin.goto("/admin");
  await field(admin, "ইমেইল").fill("admin@example.test");
  await field(admin, "পাসওয়ার্ড").fill("admin-e2e-2026");
  await click(admin, "সাইন ইন");
  await expect(admin.getByRole("heading", { name: "সারসংক্ষেপ" })).toBeVisible();
  await admin.goto("/admin/shops");
  await admin.getByPlaceholder("দোকান, মালিক বা মোবাইল").fill(`দলে ${mark}`);
  await expect(admin.getByRole("link", { name: new RegExp(`দলে ${mark}`) })).toHaveCount(2);

  // The first shop has its trial. A second shop of the same owner has no plan, so it is named and left alone.
  const bar = admin.getByRole("region", { name: "বাছা দোকানের কাজ" });
  await field(admin, `দলে ${mark} ক বাছুন`).check();
  await expect(bar).toContainText("১টি দোকান");
  await field(admin, "এই পাতার সবগুলো বাছুন").check();
  await expect(bar).toContainText("২টি দোকান");
  expect(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const dialog = admin.getByRole("dialog");
  await bar.getByRole("button", { name: "ফ্রি মেয়াদ যোগ করুন" }).click();
  await field(admin, "কত দিন").fill("১০");
  await field(admin, "কেন").fill("ঈদ");
  await dialog.getByRole("button", { name: "যোগ করুন" }).click();
  await expect(dialog).toContainText("১টি দোকানে হয়েছে, ১টিতে হয়নি");
  await expect(dialog.getByRole("listitem")).toContainText(`দলে ${mark} খ`);
  await click(admin, "বন্ধ করুন");
  await expect(bar).toBeHidden();

  await field(admin, "এই পাতার সবগুলো বাছুন").check();
  await bar.getByRole("button", { name: "দোকান বন্ধ করুন" }).click();
  await field(admin, "কারণ").fill("পরীক্ষা");
  await dialog.getByRole("button", { name: "দোকান বন্ধ করুন" }).click();
  await expect(admin.getByRole("status")).toContainText("২টি দোকানে হয়েছে");
  await expect(admin.getByRole("listitem").filter({ hasText: `দলে ${mark}` }).getByText("বন্ধ", { exact: true })).toHaveCount(2);
  await field(admin, "এই পাতার সবগুলো বাছুন").check();
  await bar.getByRole("button", { name: "আবার খুলে দিন" }).click();
  await dialog.getByRole("button", { name: "খুলে দিন" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: `দলে ${mark}` }).getByText("বন্ধ", { exact: true })).toHaveCount(0);
  await office.close();
  expect(problems).toEqual([]);
});
