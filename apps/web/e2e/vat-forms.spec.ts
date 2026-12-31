import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

test("VAT is taken back on a purchase, printed on the invoice and added up for the return", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000081" : "01799000082", "রহিম মিয়া");
  await page.goto("/settings");
  await page.getByText("দোকান ভ্যাট নেয়").click();
  await field(page, "ভ্যাটের হার (%)").fill("১৫");
  await field(page, /^BIN নম্বর/).fill("000123456-0101");
  await field(page, /^মূসক কাগজে কে সই করেন/).fill("রহিম মিয়া");
  const save = page.getByRole("button", { name: "সেভ করুন", exact: true });
  await save.click();
  await expect(page.getByText("সেভ হয়েছে").first()).toBeVisible();

  // 1,150 taka of rice with 150 VAT inside.
  const supplier = await call<{ id: string }>(page, "POST", "suppliers", { name: "করিম ট্রেডার্স", vat_number: "000999999-0202" });
  await page.goto("/purchases/new");
  await page.getByPlaceholder(/পণ্য/).fill("মিনিকেট");
  await page.getByRole("button", { name: /মিনিকেট চাল/ }).click();
  await field(page, /^পরিমাণ/).fill("10");
  await field(page, "কেনা দাম").fill("115");
  await field(page, "কার কাছ থেকে").selectOption(supplier.id);
  await click(page, "১৫% ধরুন");
  await expect(field(page, /বিলের ভেতরে ভ্যাট কত/)).toHaveValue("150");
  await expect(page.getByText("রেয়াত নিতে মূসক চালান নম্বর লাগবে।")).toBeVisible();
  await field(page, /মহাজনের মূসক চালান নম্বর/).fill("M-77");
  await expect(page.getByRole("checkbox", { name: /এই ভ্যাট রেয়াত নেব/ })).toBeChecked();
  await click(page, "কেনা সেভ করুন");
  await expect(page).toHaveURL(/\/purchases$/);

  const [rice] = await call<{ id: string }[]>(page, "GET", "products");
  const sale = await call<{ id: string }>(page, "POST", "sales", { client_id: crypto.randomUUID(), items: [{ variant_id: rice.id, quantity: "23", unit_price: "100" }], payments: [{ method: "cash", amount: "2300" }] });
  await page.goto(`/sales/view?id=${sale.id}`);
  await page.getByRole("link", { name: "মূসক ৬.৩ চালান" }).click();
  await click(page, "ক্রেতার তথ্য");
  await field(page, /^নাম/).fill("মায়ের দোয়া হোটেল");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  const paper = page.getByRole("article").first();
  await expect(paper.getByText("মায়ের দোয়া হোটেল")).toBeVisible();
  await expect(paper.getByRole("row", { name: /সর্বমোট/ })).toContainText("২,০০০.০০");
  await expect(paper.getByRole("row", { name: /সর্বমোট/ })).toContainText("৩০০.০০");

  await page.goto("/reports");
  await page.getByRole("link", { name: "মূসক ফর্ম" }).click();
  await expect(page.getByRole("row", { name: /মোট রেয়াত/ })).toContainText("৳১৫০");
  await expect(page.getByRole("row", { name: /ভ্যাট জমা দিতে হবে/ })).toContainText("৳১৫০");
  await page.getByText("খাতা ৬.২.১").click();
  await page.getByRole("link", { name: /মিনিকেট চাল/ }).click();
  await expect(page.getByRole("row", { name: /করিম ট্রেডার্স/ })).toContainText("M-77");
  const file = page.waitForEvent("download");
  await click(page, "Excel ফাইল");
  expect((await file).suggestedFilename()).toMatch(/^mushak-6\.2\.1-\d{4}-\d\d\.csv$/);
  await page.getByText("বড় চালান ৬.১০").click();
  await expect(page.getByText("এই সময়ে ২ লক্ষ টাকার বেশি কোনো চালান নেই").first()).toBeVisible();
});
