import { expect, test } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

test("an owner deletes the account on the public page, and logging in again takes it back", async ({ page }, info) => {
  const phone = info.project.name === "phone" ? "01755000071" : "01755000072";
  await openShop(page, phone, "রহিম মিয়া");
  await page.goto("/settings");
  await page.getByRole("link", { name: "অ্যাকাউন্ট মুছুন" }).click();
  await expect(page.getByText("মোছা হবে ১৪ দিন পর।")).toBeVisible();
  await field(page, "মোবাইল নম্বর").fill(phone);
  await field(page, "পাসওয়ার্ড").fill("not-this-one");
  await click(page, "অ্যাকাউন্ট মুছতে বলুন");
  await expect(page.getByRole("dialog")).toContainText(phone);
  await click(page, "বাতিল");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await call(page, "GET", "auth/me")).toBeTruthy();
  await click(page, "অ্যাকাউন্ট মুছতে বলুন");
  await click(page, "হ্যাঁ, মুছতে বলুন");
  await expect(page.getByText("নম্বর বা পাসওয়ার্ড মিলছে না।")).toBeVisible();
  await field(page, "পাসওয়ার্ড").fill(password);
  await click(page, "অ্যাকাউন্ট মুছতে বলুন");
  await click(page, "হ্যাঁ, মুছতে বলুন");
  await expect(page.getByText("অনুরোধ নেওয়া হয়েছে।")).toBeVisible();
  await expect(call(page, "GET", "auth/me")).rejects.toThrow("401");

  await page.goto("/login");
  await field(page, "মোবাইল নম্বর").fill(phone);
  await field(page, "পাসওয়ার্ড").fill(password);
  await click(page, "লগইন");
  await expect(page.getByRole("heading", { name: "শুরু করতে তিনটি কাজ" })).toBeVisible();
});

test("the privacy policy is on a page of its own in both languages", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "প্রাইভেসি পলিসি" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "প্রাইভেসি পলিসি" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Delete account", exact: true }).click();
  await expect(page).toHaveURL(/delete-account/);
});
