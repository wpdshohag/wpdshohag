import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

/** A shop buys a plan by transfer, the platform checks the money, and they talk about a problem. */
test("a shop pays for a plan, asks for help and charges VAT", async ({ page, browser, isMobile }) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const mark = isMobile ? "31" : "32";
  await openShop(page, `017990000${isMobile ? 41 : 42}`, `মালিক ${mark}`);
  await call(page, "PATCH", "shop", { name: `দোকান ${mark}` });

  const office = await browser.newContext({ locale: "bn-BD", timezoneId: "Asia/Dhaka", baseURL: "http://127.0.0.1:8100" });
  const admin = await office.newPage();
  admin.on("pageerror", (error) => problems.push(error.message));
  await admin.goto("/admin");
  await field(admin, "ইমেইল").fill("admin@example.test");
  await field(admin, "পাসওয়ার্ড").fill("admin-e2e-2026");
  await click(admin, "সাইন ইন");
  await expect(admin.getByRole("heading", { name: "সারসংক্ষেপ" })).toBeVisible();
  await admin.goto("/admin/settings");
  await field(admin, /^bKash/).fill("০১৮১২৩৪৫৬৭৮");
  await click(admin, "সেভ করুন");
  await expect(admin.getByRole("status")).toContainText("সেভ হয়েছে");

  // Sending the details starts nothing: the plan changes only after a person has seen the money.
  await page.goto("/plan");
  await expect(page.getByText("ফ্রি ট্রায়াল চলছে")).toBeVisible();
  await page.getByRole("button", { name: "স্টার্টার নিন" }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("৩ মাস", { exact: true }).click();
  await expect(dialog).toContainText("৳৫৯৭");
  await expect(dialog).toContainText("01812345678");
  await field(page, "যে নম্বর থেকে পাঠিয়েছেন").fill("০১৭১১১১১১১১");
  await field(page, "Transaction ID").fill(`trx88${mark}abc`);
  await click(page, "জমা দিন");
  await expect(dialog).toBeHidden();
  await expect(page.getByText("ফ্রি ট্রায়াল চলছে")).toBeVisible();

  // The overview says what waits, and leads there.
  await admin.goto("/admin");
  const work = admin.getByRole("link", { name: /পেমেন্ট মিলিয়ে দেখা/ });
  await expect(work).toContainText("৳৫৯৭");
  await work.click();
  await expect(admin).toHaveURL(/\/admin\/payments$/);
  const row = admin.getByRole("listitem").filter({ hasText: `TRX88${mark}ABC` });
  await row.getByRole("button", { name: "টাকা পেয়েছি" }).click();
  await click(admin, "হ্যাঁ, পেয়েছি");
  await expect(row).toBeHidden();
  await admin.goto("/admin");
  await expect(admin.locator("figure").first().getByRole("button").last()).toHaveAccessibleName(isMobile ? /৳৫৯৭$/ : /৳১,১৯৪$/);
  await expect(admin.getByRole("listitem").filter({ hasText: "টাকা মেনে নিয়েছেন" }).first()).toContainText(`দোকান ${mark}`);
  await admin.getByRole("link", { name: `দোকান ${mark}`, exact: true }).first().click();
  await expect(admin.getByText("১ দিনের ১ দিন ব্যবহার করেছে")).toBeVisible();
  for (const path of ["/admin", "/admin/shops", "/admin/shops?filter=care", "/admin/activity", "/admin/payments", "/admin/settings"]) {
    await admin.goto(path);
    await admin.waitForLoadState("networkidle");
    expect(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
  await page.reload();
  await expect(page.getByText("চালু আছে")).toBeVisible();
  await expect(page.getByRole("heading", { name: "স্টার্টার" })).toBeVisible();

  // A question goes out and its answer comes back as a notice.
  await page.goto("/support");
  await click(page, "প্রশ্ন করুন");
  await field(page, "কী নিয়ে").fill(`প্রিন্টার ${mark}`);
  await field(page, "বিস্তারিত লিখুন").fill("প্রিন্ট হয় না।");
  await click(page, "পাঠান");
  await expect(page.getByRole("heading", { name: `প্রিন্টার ${mark}` })).toBeVisible();
  await admin.goto("/admin/tickets");
  await admin.getByRole("link", { name: new RegExp(`প্রিন্টার ${mark}`) }).click();
  await field(admin, "উত্তর").fill("তার খুলে আবার লাগান।");
  await click(admin, "উত্তর দিন");
  await expect(admin.getByRole("listitem").filter({ hasText: "তার খুলে আবার লাগান।" })).toBeVisible();
  await page.goto("/");
  await click(page, /^খবর/);
  const news = page.getByRole("dialog", { name: "খবর" });
  await news.getByRole("button", { name: /টাকা|৳৫৯৭/ }).first().click();
  await expect(news).toContainText("প্ল্যান চলবে");
  await expect(news.getByRole("link", { name: "প্ল্যান ও বিল দেখুন" })).toBeVisible();
  await click(page, "সব খবর");
  await news.getByRole("button", { name: /প্রিন্টার/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(news).toBeHidden();
  await expect(page.getByRole("button", { name: "খবর", exact: true })).toBeFocused();
  await click(page, "খবর");
  await news.getByRole("button", { name: /প্রিন্টার/ }).click();
  await news.getByRole("link", { name: "উত্তর পড়ুন" }).click();
  await expect(news).toBeHidden();
  await click(page, new RegExp(`প্রিন্টার ${mark}`));
  await expect(page.getByText("তার খুলে আবার লাগান।")).toBeVisible();

  // VAT is inside the price, shown on the receipt and owed in the report.
  await page.goto("/settings");
  await page.getByText("দোকান ভ্যাট নেয়").click();
  await field(page, "ভ্যাটের হার (%)").fill("৭.৫");
  await click(page, "সেভ করুন");
  await expect(page.getByRole("status").filter({ hasText: "সেভ" })).toBeVisible();
  const [product] = await call<{ id: string }[]>(page, "GET", "products");
  const sale = await call<{ id: string }>(page, "POST", "sales", { client_id: crypto.randomUUID(), items: [{ variant_id: product.id, quantity: "2", unit_price: "100" }], payments: [{ method: "cash", amount: "200" }] });
  await page.goto(`/sales/view?id=${sale.id}`);
  await expect(page.getByText("৳১৩.৯৫")).toBeVisible();
  await page.goto("/reports");
  await expect(page.getByText("সরকারকে দিতে হবে").locator("..")).toContainText("৳১৩.৯৫");

  // Nothing here is wider than the screen, and a shop's own sign-in does not open the panel.
  for (const path of ["/plan", "/notices", "/support", "/settings"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
  await office.close();
  expect(problems).toEqual([]);
});
