import { expect, test, type Page } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

const day = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(Date.now() + days * 86_400_000));
const tile = (page: Page, name: RegExp) => page.getByRole("listitem").getByRole("button", { name }).first();
const openBill = async (page: Page, isMobile: boolean) => { if (isMobile) await click(page, /^বিল/); };

/** Sizes, expiry, serial numbers with warranty, instalments, returns to a supplier and labels. */
test("a clothing size, a dated medicine and a phone on instalments go through the shop", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await openShop(page, isMobile ? "01799000031" : "01799000032", "রহিম মিয়া");

  // A shirt in three sizes, of which XL costs more.
  await page.goto("/products?add=1");
  const dialog = page.getByRole("dialog");
  await field(page, "পণ্যের নাম").fill("শার্ট");
  await dialog.getByLabel("বিক্রির দাম", { exact: true }).fill("500");
  await dialog.getByText("সাইজ, বারকোড, মেয়াদ, ওয়ারেন্টি ও ধরন").click();
  await dialog.getByLabel(/^সাইজ বা রং/).fill("M, L, XL");
  await field(page, "স্টক: M").fill("৪");
  await field(page, "স্টক: XL").fill("২");
  await field(page, "বিক্রির দাম: XL").fill("৫৫০");
  await field(page, "প্রতি একক কেনা দাম").fill("300");
  await click(page, "সেভ করুন");
  await expect(page.getByRole("button", { name: "শার্ট XL" })).toBeVisible();

  await page.goto("/pos");
  await tile(page, /শার্ট/).click();
  await expect(dialog).toContainText("৳৫৫০");
  await dialog.getByRole("button", { name: /^XL/ }).click();
  await openBill(page, isMobile);
  await expect(page.getByRole("textbox", { name: "পরিমাণ: শার্ট XL" })).toHaveValue("1");
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await expect(dialog).toContainText("৳৫৫০");

  // Two batches of a medicine on one bill, then part of one goes back to the supplier.
  await call(page, "POST", "products", { name: "নাপা", unit: "packet", sale_price: "12", tracks_expiry: true });
  await call(page, "POST", "products", { name: "রেডমি ১৩", unit: "pc", sale_price: "15000", tracks_serials: true, warranty_months: 12 });
  await call(page, "POST", "suppliers", { name: "স্কয়ার ডিপো" });
  await page.goto("/purchases/new");
  const find = page.getByRole("searchbox");
  await find.fill("নাপা");
  await page.getByRole("button", { name: /^নাপা/ }).click();
  await click(page, "একই পণ্যের আরেক ব্যাচ");
  const lines = page.getByRole("listitem").filter({ has: page.getByLabel(/^পরিমাণ/) });
  for (const [index, amount, date, batch] of [[0, "10", day(10), "B1"], [1, "20", day(300), "B2"]] as const) {
    await lines.nth(index).getByLabel(/^পরিমাণ/).fill(amount);
    await lines.nth(index).getByLabel("কেনা দাম").fill("8");
    await lines.nth(index).getByLabel("মেয়াদ শেষ").fill(date);
    await lines.nth(index).getByLabel("ব্যাচ নম্বর").fill(batch);
  }
  await find.fill("রেডমি");
  await page.getByRole("button", { name: /^রেডমি/ }).click();
  const serial = page.getByLabel("IMEI বা সিরিয়াল: রেডমি ১৩");
  for (const number of ["356789012345671", "356789012345689"]) { await serial.fill(number); await serial.press("Enter"); }
  await lines.nth(2).getByLabel("কেনা দাম").fill("13000");
  await expect(lines.nth(2).getByLabel(/^পরিমাণ/)).toHaveValue("2");
  await field(page, "কার কাছ থেকে").selectOption({ label: "স্কয়ার ডিপো" });
  await click(page, "কেনা সেভ করুন");
  await expect(page.getByText("স্টকে মাল যোগ হয়েছে")).toBeVisible();
  const [purchase] = await call<{ id: string }[]>(page, "GET", "purchases");
  await page.goto(`/purchases/view?id=${purchase.id}`);
  await click(page, "মহাজনকে ফেরত দিন");
  await field(page, "পরিমাণ: নাপা B1").fill("4");
  await dialog.getByLabel("356789012345689").check();
  await expect(dialog).toContainText("৳১৩,০৩২");
  await field(page, "কেন ফেরত").fill("প্যাকেট ছেঁড়া");
  await click(page, "ফেরত সেভ করুন");
  await expect(page.getByText(/দেনা কমেছে ৳১৩,০৩২/)).toBeVisible();

  // Six packets of the first batch are left, and they are the ones about to expire.
  await page.goto("/");
  await page.getByRole("link", { name: /১টি মালের মেয়াদ/ }).click();
  const batch = page.getByRole("listitem").filter({ hasText: "B1" });
  await expect(batch).toContainText("৬ প্যাকেট");
  await batch.getByRole("button", { name: "ফেলে দিন" }).click();
  await dialog.getByLabel("কারণ").fill("ভেজা");
  await dialog.getByRole("button", { name: "ফেলে দিন" }).click();
  await expect(page.getByRole("heading", { name: "এই সময়ে কোনো মাল মেয়াদ পেরোবে না" })).toBeVisible();

  // The phone is found by its IMEI and sold in three parts.
  await call(page, "POST", "customers", { name: "রিনা", phone: "01711111112" });
  await page.goto("/pos");
  await page.getByRole("searchbox").fill("356789012345671");
  await page.getByRole("searchbox").press("Enter");
  await openBill(page, isMobile);
  await expect(page.getByRole("status").filter({ hasText: "১টির মধ্যে ১টি দেওয়া হয়েছে" })).toBeVisible();
  await click(page, "টাকা নিন");
  await field(page, "ক্রেতা দিলেন").fill("5000");
  await click(page, "ক্রেতা বাছুন");
  await dialog.getByRole("button", { name: /রিনা/ }).click();
  await click(page, "কিস্তিতে দেবেন");
  await expect(dialog).toContainText("৳৩,৩৩৩");
  await expect(dialog).toContainText("৳৩,৩৩৪");
  await click(page, "বাকিসহ বিক্রি শেষ করুন");
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("356789012345671");
  await expect(page.getByRole("article")).toContainText("ওয়ারেন্টি");

  await page.goto("/customers");
  await page.getByRole("link", { name: "কিস্তির তালিকা" }).click();
  await click(page, "কিস্তি নিন");
  await dialog.getByRole("button", { name: "৳৩,৩৩৩" }).click();
  await click(page, "সেভ করুন");
  await expect(page.getByRole("listitem").filter({ hasText: "রিনা" })).toContainText("৳৬,৬৬৭");

  await page.goto("/products/serials");
  await page.getByRole("searchbox").fill("356789012345671");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("link", { name: "রিনা" })).toBeVisible();
  await expect(page.getByText(/ওয়ারেন্টি .* পর্যন্ত/)).toBeVisible();

  await page.goto("/products/labels");
  await page.getByRole("searchbox").fill("শার্ট M");
  await page.getByRole("button", { name: "শার্ট M" }).click();
  await click(page, "বারকোড বানান");
  await field(page, "কয়টা: শার্ট M").fill("8");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".labels .label")).toHaveCount(8);
  await expect(page.locator(".labels .label").first()).toBeVisible();
  expect(problems).toEqual([]);
});
