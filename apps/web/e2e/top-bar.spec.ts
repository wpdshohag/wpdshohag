import { expect, test } from "@playwright/test";
import { call, openShop } from "./helpers";

test("a customer is found from any page, and dark mode is one tap away", async ({ page, isMobile }, info) => {
  await openShop(page, info.project.name === "phone" ? "01755000041" : "01755000042", "রহিম মিয়া");
  await call(page, "POST", "customers", { name: "রিনা আক্তার", phone: "01711111112", opening_balance: "1200" });
  await call(page, "POST", "customers", { name: "রিপন দাস", phone: "01811111113" });

  await page.goto("/products");
  const search = page.getByRole("combobox", { name: "ক্রেতা খুঁজুন" });
  await search.fill("রি");
  await expect(page.getByRole("option")).toHaveCount(2);
  await expect(page.getByRole("option", { name: "রিনা আক্তার" })).toContainText("৳১,২০০");
  await search.press("ArrowDown");
  await expect(page.getByRole("option", { name: "রিপন দাস" })).toHaveAttribute("aria-selected", "true");
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: "রিপন দাস" })).toBeVisible();

  // A number in Bangla digits, tapped this time, straight from one customer to another.
  // On a phone, a customer's own page shows the name there, and the search opens from its icon.
  if (isMobile) await page.getByRole("button", { name: "ক্রেতা খুঁজুন" }).click();
  await search.fill("০১৭১১");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: "রিনা আক্তার" }).click();
  await expect(page.getByRole("heading", { name: "রিনা আক্তার" })).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(0);
  if (isMobile) await page.getByRole("button", { name: "ক্রেতা খুঁজুন" }).click();
  await search.fill("কেউ না");
  await expect(page.getByText("কিছু পাওয়া যায়নি")).toBeVisible();
  await search.press("Escape");
  await expect(page.getByText("কিছু পাওয়া যায়নি")).toBeHidden();

  await page.getByRole("button", { name: "ডার্ক মোড চালু করুন" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/settings");
  await expect(page.getByRole("radio", { name: "গাঢ়" })).toBeChecked();
  await page.getByRole("button", { name: "ডার্ক মোড বন্ধ করুন" }).click();
  await expect(page.getByRole("radio", { name: "উজ্জ্বল" })).toBeChecked();
});
