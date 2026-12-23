import { expect, test, type Page } from "@playwright/test";

const password = "khata-2026-test";
const phoneFor = (project: string) => (project === "phone" ? "01799000001" : "01799000002");
const field = (page: Page, label: string | RegExp) => page.getByLabel(label, { exact: typeof label === "string" });
const click = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();

/** One shopkeeper's first day. PRD stories: AUTH-1, POS-1, POS-6, BAKI-2. */
test("a new shopkeeper sells on credit, collects, cancels and reads the profit", async ({ page, isMobile }, info) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !/401|422/.test(message.text())) problems.push(message.text()); });

  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "লগইন" }).click();
  await expect(page).toHaveURL(/login/);
  await page.getByRole("link", { name: "নতুন অ্যাকাউন্ট" }).click();
  await expect(page).toHaveURL(/signup/); // The login page has a field with the same label.
  await field(page, "মোবাইল নম্বর").fill(phoneFor(info.project.name));
  await click(page, "কোড পাঠান");
  const code = (await page.getByRole("status").filter({ hasText: "আপনার কোড" }).innerText()).match(/\d{6}/)![0];
  await field(page, "৬ সংখ্যার কোড").fill(code);
  await field(page, "আপনার নাম").fill("আব্দুল করিম");
  await field(page, "পাসওয়ার্ড").fill(password);
  await click(page, "অ্যাকাউন্ট খুলুন");

  await field(page, "দোকানের নাম").fill("করিম স্টোর");
  await field(page, /ক্যাশ বাক্সে/).fill("৫০০");
  await click(page, "দোকান চালু করুন");
  await expect(page.getByRole("heading", { name: "শুরু করতে তিনটি কাজ" })).toBeVisible();

  await page.goto("/products?add=1");
  await field(page, "পণ্যের নাম").fill("মিনিকেট চাল");
  await field(page, "একক").selectOption("kg");
  await field(page, "বিক্রির দাম").fill("১০০");
  await field(page, "এখন স্টকে আছে").fill("20");
  await field(page, "প্রতি একক কেনা দাম").fill("80");
  await click(page, "সেভ করুন");
  await expect(page.getByRole("row", { name: /মিনিকেট চাল/ })).toContainText("২০");

  // 3 kg at 100 = 300. The customer pays 100 and owes 200.
  await page.goto("/pos");
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await tile.click(); await tile.click(); await tile.click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await field(page, "ক্রেতা দিলেন").fill("100");
  await expect(page.getByRole("dialog")).toContainText("২০০");
  await page.getByRole("dialog").locator("button[type=submit]").click();
  await page.getByPlaceholder("নাম বা মোবাইল নম্বর").fill("রহিমা বেগম");
  await click(page, /রহিমা বেগম.*নতুন ক্রেতা/);
  await click(page, "সেভ করুন");
  await click(page, "বাকিসহ বিক্রি শেষ করুন");
  await expect(page.getByRole("heading", { name: "বিক্রি হয়ে গেছে" })).toBeVisible();
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("রহিমা বেগম");

  // She pays 50 of the 200, so 150 is left.
  await page.goto("/customers");
  await page.getByRole("link", { name: /রহিমা বেগম/ }).click();
  await click(page, "বাকি জমা নিন");
  await field(page, "কত টাকা দিলেন").fill("50");
  await page.getByRole("dialog").locator("button[type=submit]").click();
  await expect(page.getByRole("status").filter({ hasText: "১৫০" })).toBeVisible();

  // Sales 300 - cost 240 - expense 20 = 40.
  await page.goto("/expenses");
  await click(page, "খরচ লিখুন");
  await field(page, "টাকা").fill("20");
  await click(page, "সেভ করুন");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/reports");
  await expect(page.getByRole("definition").filter({ hasText: "৪০" }).last()).toBeVisible();

  // Cancelling the sale leaves only the expense: a loss of 20.
  await page.goto("/sales");
  await page.getByRole("link", { name: /রহিমা বেগম/ }).click();
  await click(page, "বিক্রি বাতিল করুন");
  await field(page, "কেন বাতিল করছেন").fill("ভুল হয়েছে");
  await page.getByRole("dialog").getByRole("button", { name: "বিক্রি বাতিল করুন" }).click();
  await expect(page.getByRole("article")).toContainText("বাতিল");
  await page.goto("/reports");
  await expect(page.getByText("লোকসান")).toBeVisible();

  await page.goto("/settings");
  await click(page, "লগআউট");
  await expect(page).toHaveURL(/login/);
  expect(problems).toEqual([]);
});
