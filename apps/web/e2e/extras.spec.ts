import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

/** Branches, quotations, deliveries with cash on delivery, wages and ready-made questions, as an owner uses them. */
test("an owner opens a branch, sends goods there and keeps the two apart", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000051" : "01799000052", "রহিম মিয়া");
  await page.goto("/settings");
  await click(page, "শাখা যোগ করুন");
  await field(page, "শাখার নাম").fill("উত্তরা শাখা");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "উত্তরা শাখা" })).toBeVisible();

  await page.goto("/transfers/new");
  await page.getByRole("searchbox").fill("চাল");
  await page.getByRole("button", { name: /মিনিকেট চাল/ }).click();
  await field(page, "পরিমাণ: মিনিকেট চাল").fill("২৫");
  await expect(page.getByText("এখানে আছে মাত্র ২০ কেজি")).toBeVisible();
  await field(page, "পরিমাণ: মিনিকেট চাল").fill("৫");
  await field(page, "যে শাখায় যাবে").selectOption({ label: "উত্তরা শাখা" });
  await page.locator("main").getByRole("button", { name: "মাল পাঠান" }).click();
  await expect(page.getByRole("article")).toContainText("T-00001");
  await expect(page.getByRole("article")).toContainText("৫ কেজি");

  // The till of the other branch has its own stock, and a sale there is not in the main shop's day.
  await page.goto("/");
  await page.getByLabel("কোন শাখা খোলা আছে").filter({ visible: true }).selectOption({ label: "উত্তরা শাখা" });
  await page.goto("/pos");
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await expect(tile).toContainText("৫ কেজি");
  await tile.click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("উত্তরা শাখা");
  await page.goto("/");
  await expect(page.getByText("(১টি বিক্রি)")).toBeVisible();
  await page.getByLabel("কোন শাখা খোলা আছে").filter({ visible: true }).selectOption({ label: "মূল দোকান" });
  await page.goto("/");
  await expect(page.getByText("এখনো বিক্রি হয়নি").first()).toBeVisible();
  await page.getByText("সব শাখা", { exact: true }).click();
  await expect(page.getByText("(১টি বিক্রি)")).toBeVisible();
});

test("a quotation becomes a sale, goes out by courier and the money comes back", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000053" : "01799000054", "রহিম মিয়া");
  await page.goto("/pos");
  const tile = page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first();
  await tile.click(); await tile.click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "বিক্রি নয়, কোটেশন দিন");
  await field(page, "দাম: মিনিকেট চাল").fill("৯৫");
  await page.getByLabel(/^ক্রেতার নাম/).fill("করিম সাহেব");
  await page.getByRole("dialog").getByLabel(/^মোবাইল নম্বর/).fill("01711111121");
  await click(page, "কোটেশন তৈরি করুন");
  await expect(page.getByRole("article")).toContainText("Q-00001");
  await expect(page.getByRole("article")).toContainText("৳১৯০");

  // At the till: the promised price, for the same customer, all of it on credit.
  await page.locator("main").getByRole("link", { name: "বিক্রি করুন" }).click();
  if (isMobile) await click(page, /^বিল/);
  await expect(page.getByText("Q-00001 কোটেশনের দামে বিক্রি হচ্ছে").locator("visible=true")).toBeVisible();
  await click(page, "টাকা নিন");
  await expect(page.getByRole("dialog")).toContainText("করিম সাহেব");
  await field(page, "ক্রেতা দিলেন").fill("0");
  await click(page, "বাকিসহ বিক্রি শেষ করুন");
  await page.getByRole("link", { name: "রসিদ দেখুন" }).click();
  await expect(page.getByRole("article")).toContainText("৳১৯০");

  await click(page, "কুরিয়ারে পাঠান");
  await field(page, "কুরিয়ার").fill("Pathao");
  await expect(field(page, "মোবাইল নম্বর")).toHaveValue("01711111121");
  await field(page, "পুরো ঠিকানা").fill("বাসা ৪, ধানমন্ডি");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  await page.getByRole("button", { name: /Pathao/ }).click();
  await click(page, "ক্রেতা পেয়েছেন");
  await expect(page.getByRole("button", { name: /ক্রেতা পেয়েছেন.*Pathao/ })).toBeVisible();

  // Pathao hands over 130 of the 190 and keeps 60.
  await page.goto("/deliveries");
  await click(page, "টাকা বুঝে নিন");
  await page.getByLabel(/^কুরিয়ারের খরচ/).fill("60");
  await expect(page.getByRole("dialog")).toContainText("৳১৩০");
  await click(page, "টাকা পেয়েছি");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("কুরিয়ারের কাছে পাওনা")).toBeHidden();
  // 500 to start with, and 130.
  const position = await call<{ position: { money: { cash: string }; receivable: string; with_couriers: string } }>(page, "GET", "dashboard");
  expect(position.position).toMatchObject({ money: { cash: "630.00" }, receivable: "0.00", with_couriers: "0.00" });
});

test("wages are written, paid ahead only on purpose, and questions are answered from the books", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000055" : "01799000056", "রহিম মিয়া");
  await page.goto("/payroll");
  await click(page, "লোক যোগ করুন");
  await field(page, "নাম").fill("সুমন");
  await field(page, "মাসিক বেতন").fill("৩০০");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  await click(page, "এ মাসের বেতন লিখুন");
  await click(page, "বেতন লিখে রাখুন");
  await expect(page.getByRole("link", { name: /সুমন/ })).toContainText("দেওয়া বাকি");
  await page.getByRole("link", { name: /সুমন/ }).click();
  await click(page, "টাকা দিন");
  await field(page, "টাকা").fill("৩৫০");
  await page.getByRole("dialog").locator("button[type=submit]").click();
  await click(page, "আগাম হিসেবে দিন");
  await expect(page.getByText("আগাম নিয়েছেন").first()).toBeVisible();

  await page.goto("/assistant");
  await page.getByRole("button", { name: "আজ কত লাভ হলো?" }).click();
  await expect(page.getByText("লোকসান")).toBeVisible();
  await expect(page.getByText("৳৩০০", { exact: true })).toBeVisible();
  // Without a key on the server, no box to type in is offered.
  await expect(page.getByText("নিজের মতো প্রশ্ন করুন")).toBeHidden();
});
