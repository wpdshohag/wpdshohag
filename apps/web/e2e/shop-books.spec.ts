import { expect, test } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

test("an owner keeps a backup, resets the shop, brings the backup back and returns to earlier records", async ({ page, browser }, info) => {
  const phone = info.project.name === "phone" ? "01755000061" : "01755000062";
  await openShop(page, phone, "রহিম মিয়া");
  await call(page, "POST", "customers", { name: "রিনা আক্তার", phone: "01711111112", opening_balance: "1200" });

  // The same owner on a second device, which knows nothing of what follows.
  const second = await browser.newContext({ baseURL: info.project.use.baseURL, locale: "bn-BD" });
  const other = await second.newPage();
  await other.goto("/login");
  await call(other, "POST", "auth/login", { phone, password });
  await other.goto("/products");
  await expect(other.getByText("মিনিকেট চাল").first()).toBeVisible();

  await page.goto("/settings");
  const [file] = await Promise.all([page.waitForEvent("download"), click(page, "ব্যাকআপ নামান")]);
  expect(file.suggestedFilename()).toMatch(/^khatapati-backup-\d{4}-\d\d-\d\d\.json\.gz$/);
  const path = info.outputPath("backup.json.gz");
  await file.saveAs(path);

  // A wrong password changes nothing.
  await click(page, "সব রিসেট");
  await expect(page.getByRole("dialog")).toContainText("মুছে যাবে না");
  await field(page, "নিশ্চিত করতে আপনার পাসওয়ার্ড দিন").fill("wrong-password");
  await click(page, "রিসেট করে নতুন শুরু করুন");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("পাসওয়ার্ড ভুল");
  await field(page, "নিশ্চিত করতে আপনার পাসওয়ার্ড দিন").fill(password);
  await click(page, "রিসেট করে নতুন শুরু করুন");
  await expect(page.getByText("শুরু করতে তিনটি কাজ")).toBeVisible();
  await page.goto("/products");
  await expect(page.getByText("প্রথম পণ্যটি যোগ করুন")).toBeVisible();

  // The second device follows by itself.
  await other.getByRole("searchbox").first().fill("চাল");
  await expect(other.getByText("মিনিকেট চাল")).toHaveCount(0);
  await expect.poll(() => other.evaluate(() => localStorage.getItem("dokanos.shop"))).toBe(await page.evaluate(() => localStorage.getItem("dokanos.shop")));
  await second.close();

  // A file that is no backup is refused before anything is asked.
  await page.goto("/settings");
  const chooser = page.locator("#backup input[type=file]");
  await chooser.setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("name,price") });
  await expect(page.locator("#backup").getByRole("alert")).toContainText("ব্যাকআপ ফাইল নয়");
  await chooser.setInputFiles(path);
  await expect(page.getByRole("dialog")).toContainText("রহিম স্টোর");
  await expect(page.getByRole("dialog")).toContainText("১টি পণ্য, ১ জন ক্রেতা");
  await field(page, "নিশ্চিত করতে আপনার পাসওয়ার্ড দিন").fill(password);
  await click(page, "ব্যাকআপ চালু করুন");
  await expect(page.getByText("ব্যাকআপ চালু হয়েছে")).toBeVisible();
  await page.goto("/customers");
  await expect(page.getByText("রিনা আক্তার")).toBeVisible();

  // Both earlier sets of records are kept. The first one opens again.
  await page.goto("/settings");
  await expect(page.locator("#backup").getByRole("button", { name: "ফিরে যান" })).toHaveCount(2);
  await page.locator("#backup li").filter({ hasText: "১টি পণ্য" }).getByRole("button", { name: "ফিরে যান" }).click();
  await field(page, "নিশ্চিত করতে আপনার পাসওয়ার্ড দিন").fill(password);
  await click(page, "আগের হিসাব চালু করুন");
  await expect(page.getByText("আগের হিসাব চালু হয়েছে")).toBeVisible();
  await page.goto("/products");
  await expect(page.getByText("মিনিকেট চাল").first()).toBeVisible();
});
