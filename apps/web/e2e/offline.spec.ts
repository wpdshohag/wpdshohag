import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

/** PRD stories OFF-1 to OFF-4. */
test("the till opens and sells without internet, then saves each sale once", async ({ page, context, isMobile }) => {
  await openShop(page, isMobile ? "01799000011" : "01799000012", "রহিম মিয়া");
  await page.goto("/pos");
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await expect(tile).toBeVisible();
  // Ready once the app and the product list are both on the device.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open("dokanos");
    open.onsuccess = () => { const get = open.result.transaction("snapshots").objectStore("snapshots").count(); get.onsuccess = () => { resolve(get.result); open.result.close(); }; };
  }))).toBe(1);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/ইন্টারনেট নেই। বিক্রি চলবে/)).toBeVisible();

  // 2 kg on credit to someone new.
  await tile.click(); await tile.click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await field(page, "ক্রেতা দিলেন").fill("50");
  await page.getByRole("dialog").locator("button[type=submit]").click();
  await page.getByPlaceholder("নাম বা মোবাইল নম্বর").fill("সালমা");
  await click(page, /সালমা.*নতুন ক্রেতা/);
  await click(page, "সেভ করুন");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("মোবাইল নম্বর");
  await field(page, /মোবাইল নম্বর/).fill("০১৭১২৩৪৫৬৭৮");
  await click(page, "সেভ করুন");
  await click(page, "বাকিসহ বিক্রি শেষ করুন");
  await expect(page.getByText("ইন্টারনেট এলে জমা হবে")).toBeVisible();
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("সালমা");
  await expect(page.getByRole("article")).toContainText("OFF-");

  // The device remembers the sale after a restart, and shows the lower stock.
  await page.goto("/pos");
  await expect(tile).toContainText("১৮");
  await expect(page.getByRole("link", { name: /১টি বিক্রি এই ফোনে জমা আছে/ })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "লগআউট" })).toBeDisabled();

  await context.setOffline(false);
  await page.goto("/waiting");
  await expect(page.getByText("জমা হয়েছে", { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  const sales = await call<{ total: string; due: string; customer: { name: string } }[]>(page, "GET", "sales");
  expect(sales).toHaveLength(1);
  expect(sales[0]).toMatchObject({ total: "200.00", due: "150.00", customer: { name: "সালমা" } });
  const [product] = await call<{ stock: string }[]>(page, "GET", "products");
  expect(product.stock).toBe("18.000");
});

test("an answer lost on the way does not make a second sale", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000013" : "01799000014", "জামাল");
  // The server records the sale, but the till never hears back.
  let lost = 0;
  await page.route("**/api/v1/sales", async (route) => {
    if (route.request().method() === "POST" && lost++ === 0) { await route.fetch(); await route.abort(); } else await route.continue();
  });
  await page.goto("/pos");
  await page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first().click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await expect(page.getByText("ইন্টারনেট এলে জমা হবে")).toBeVisible();
  await page.goto("/waiting");
  await expect(page.getByText("জমা হয়েছে", { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(lost).toBe(2);
  expect(await call<unknown[]>(page, "GET", "sales")).toHaveLength(1);
});
