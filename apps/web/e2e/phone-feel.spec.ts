import { expect, test } from "@playwright/test";
import { barcode } from "../lib/barcode";
import { call, click, openShop } from "./helpers";

test.beforeEach(({ isMobile }) => { test.skip(!isMobile, "This is about phones only."); });

test("a page below a tab has its name and the way back at the top, and the search is one tap away", async ({ page }) => {
  await openShop(page, "01799000101", "সেলিম");
  const { id } = await call<{ id: string }>(page, "POST", "customers", { name: "রিনা আক্তার", phone: "01711111112", opening_balance: "1200" });
  await page.goto("/customers");
  await expect(page.getByRole("button", { name: "ফিরে যান" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: /রিনা/ }).first().click();
  const heading = page.getByRole("heading", { name: "রিনা আক্তার", level: 1 });
  await expect(heading).toBeInViewport();
  await page.getByRole("button", { name: "ফিরে যান" }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("বাকি খাতা");

  // Opened directly, there is no earlier page, so it goes up to the list.
  await page.goto(`/customers/view?id=${id}`);
  await page.getByRole("button", { name: "ফিরে যান" }).click();
  await expect(page).toHaveURL(/\/customers$/);

  await page.goto("/expenses");
  await page.getByRole("button", { name: "ক্রেতা খুঁজুন" }).click();
  const search = page.getByRole("combobox", { name: "ক্রেতা খুঁজুন" });
  await expect(search).toBeFocused();
  await search.fill("রিনা");
  await page.getByRole("option", { name: "রিনা আক্তার" }).click();
  await expect(heading).toBeVisible();
  await expect(search).toHaveCount(0);
});

test("the save button and the open field stay above the keyboard", async ({ page }) => {
  await openShop(page, "01799000102", "নাসির");
  await page.goto("/customers");
  await click(page, /ক্রেতা যোগ/);
  const save = page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" });
  await expect(save).toBeInViewport({ ratio: 1 });
  const { width, height } = page.viewportSize()!;
  // Android makes the page shorter when the keyboard opens.
  await page.setViewportSize({ width, height: Math.round(height * 0.55) });
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(page.locator("nav.tabs")).toBeHidden();
  await page.setViewportSize({ width, height });
  await expect(page.locator("nav.tabs")).toBeVisible();
});

test("a phone without a barcode reader of its own scans with ours", async ({ page }) => {
  await openShop(page, "01799000103", "জসিম");
  await call(page, "POST", "products", { name: "লাক্স সাবান", unit: "pc", sale_price: "60", opening_stock: "5", purchase_cost: "50", barcode: "4006381333931" });
  // The camera is a drawing of that product's barcode.
  await page.addInitScript((widths) => {
    delete (window as unknown as Record<string, unknown>).BarcodeDetector;
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 480;
    const draw = () => {
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = "#fff"; pen.fillRect(0, 0, 640, 480); pen.fillStyle = "#000";
      let x = 100;
      widths.forEach((w, i) => { if (i % 2 === 0) pen.fillRect(x, 120, w * 3, 220); x += w * 3; });
    };
    draw(); setInterval(draw, 100);
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(10);
  }, barcode("4006381333931")!);
  await page.goto("/pos");
  await click(page, "ক্যামেরায় স্ক্যান করুন");
  await expect(page.getByText(/লাক্স সাবান/).last()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /^বিল/ })).toContainText("৳৬০", { timeout: 15_000 });
});
