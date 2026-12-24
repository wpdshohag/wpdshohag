import { expect, test } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

/** Staff, returns, cash count, import and a Baki reminder. PRD stories TEAM-1, RET-1, CASH-2, DATA-1, BAKI-7. */
test("an owner hires a cashier, takes goods back, counts the cash and brings in a price list", async ({ page, isMobile }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await openShop(page, isMobile ? "01799000021" : "01799000022", "রহিম মিয়া");
  const cashier = isMobile ? "01799000023" : "01799000024";

  await page.goto("/team");
  await click(page, "কর্মচারী যোগ করুন");
  await field(page, "নাম").fill("সুমন");
  await field(page, "মোবাইল নম্বর").fill(cashier);
  await field(page, "প্রথম পাসওয়ার্ড").fill("dokan-1234");
  await page.getByRole("dialog").locator("button[type=submit]").click();
  await expect(page.getByRole("button", { name: "সুমন" })).toBeVisible();

  // An amount without a product, then two kilos of rice, of which one comes back.
  await page.goto("/pos");
  await click(page, "শুধু টাকা লিখুন");
  await field(page, "টাকা").fill("১৫");
  await click(page, "বিলে যোগ করুন");
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await tile.click(); await tile.click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await click(page, "পণ্য ফেরত নিন");
  await field(page, "পরিমাণ: মিনিকেট চাল").fill("1");
  await expect(page.getByRole("dialog")).toContainText("৳১০০");
  await field(page, "কেন ফেরত").fill("পোকা ছিল");
  await click(page, "ফেরত সেভ করুন");
  await expect(page.getByRole("article")).toContainText("ফেরত R-00001");

  // 500 + 215 - 100 = 615 should be in the box, and 610 is.
  await page.goto("/cash");
  await click(page, "ক্যাশ গুনে মিলান");
  await expect(page.getByRole("dialog")).toContainText("৳৬১৫");
  await field(page, "গুনে কত পেলেন").fill("610");
  await expect(page.getByRole("dialog")).toContainText("৳৫ কম আছে");
  await click(page, "গণনা সেভ করুন");
  await expect(page.getByText(/গুনে ৳৬১০ পেয়েছেন/)).toBeVisible();

  await page.goto("/data");
  await field(page, "এখানে পেস্ট করুন").fill("পণ্যের নাম\tদাম\tএকক\tস্টক\tকেনা দাম\nলবণ\t৪০\tপ্যাকেট\t১০\t৩২\nচিনি\tভুল\tকেজি\t\t\nমিনিকেট চাল\t100\tকেজি\t\t");
  await click(page, "মিলিয়ে দেখুন");
  await expect(page.getByText("সারি ৩: বিক্রির দাম ঠিক করুন")).toBeVisible();
  await click(page, "১টি যোগ করুন");
  await expect(page.getByText("১টি যোগ হয়েছে")).toBeVisible();
  const file = page.waitForEvent("download");
  await page.getByRole("listitem").filter({ hasText: "পণ্য ও স্টক" }).getByRole("button").click();
  expect((await file).suggestedFilename()).toMatch(/^khatapati-products-.*\.csv$/);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  await call(page, "POST", "customers", { name: "রহিমা", phone: "01711111111", opening_balance: "300", due_date: today });
  await page.goto("/");
  await page.getByRole("link", { name: /১ জনের আজ বাকি দেওয়ার কথা/ }).click();
  await page.getByRole("link", { name: /রহিমা/ }).click();
  await click(page, "তাগাদা দিন");
  const whatsapp = page.getByRole("link", { name: "WhatsApp" });
  expect(decodeURIComponent((await whatsapp.getAttribute("href"))!)).toMatch(/^https:\/\/wa\.me\/8801711111111\?text=প্রিয় রহিমা,[\s\S]*৳৩০০/);

  // The cashier chooses a password, sells, and does not see what is not theirs.
  await page.goto("/settings");
  await click(page, "লগআউট");
  await field(page, "মোবাইল নম্বর").fill(cashier);
  await field(page, "পাসওয়ার্ড").fill("dokan-1234");
  await click(page, "লগইন");
  await field(page, "প্রথম পাসওয়ার্ড").fill("dokan-1234");
  await field(page, "নতুন পাসওয়ার্ড").fill(password);
  await click(page, "পাসওয়ার্ড বদলান");
  await expect(page.getByText("পাসওয়ার্ড বদলেছে")).toBeVisible();
  await page.goto("/pos");
  await expect(page.getByRole("listitem").getByRole("button", { name: /লবণ/ }).first()).toBeVisible();
  if (!isMobile) await expect(page.getByRole("link", { name: "ক্যাশ বই" })).toHaveCount(0);
  expect(problems).toEqual([]);
});
