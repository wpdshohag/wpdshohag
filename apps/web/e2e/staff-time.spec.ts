import { expect, test } from "@playwright/test";
import { call, click, field, openShop } from "./helpers";

test("attendance is one tap, missed days lower the salary, and the seller earns a commission", async ({ page, isMobile }) => {
  await openShop(page, isMobile ? "01799000071" : "01799000072", "রহিম মিয়া");
  await page.goto("/payroll");
  await click(page, "লোক যোগ করুন");
  await field(page, "নাম").fill("সুমন");
  await field(page, "মাসিক বেতন").fill("৩১০০");
  await field(page, /বিক্রির ওপর কমিশন/).fill("৫");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  await expect(page.getByRole("link", { name: /সুমন/ })).toBeVisible();
  await call(page, "POST", "payroll/workers", { name: "রিনা", monthly_salary: "1000" });

  await page.goto("/attendance");
  const sumon = page.getByRole("group", { name: "সুমন" });
  await sumon.getByRole("button", { name: "আসেননি" }).click();
  await click(page, "বাকি সবাই এসেছেন");
  await expect(page.getByText("১ জন এসেছেন, ১ জন আসেননি")).toBeVisible();
  await page.reload();
  await expect(sumon.getByRole("button", { name: "আসেননি" })).toHaveAttribute("aria-pressed", "true");
  await page.getByText("মাসের খাতা").click();
  await expect(page.getByRole("row", { name: /সুমন/ }).getByText("আসেননি")).toBeAttached();

  // 100 taka of rice sold by Sumon earns 5.
  await page.goto("/pos");
  await page.getByRole("button", { name: /মিনিকেট চাল/ }).first().click();
  if (isMobile) await page.getByRole("button", { name: /^বিল/ }).click();
  await click(page, "টাকা নিন");
  await field(page, "কে বিক্রি করেছেন").selectOption({ label: "সুমন" });
  await click(page, "বিক্রি শেষ করুন");
  await expect(page.getByRole("heading", { name: "বিক্রি হয়ে গেছে" })).toBeVisible();

  await page.goto("/payroll");
  await expect(page.getByText("কমিশন জমেছে ৳৫")).toBeVisible();
  await click(page, "এ মাসের বেতন লিখুন");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/^বেতন, ১ দিন আসেননি/)).toBeVisible();
  const salary = field(page, "বেতন: সুমন");
  const cut = await salary.inputValue();
  expect(Number(cut)).toBeLessThan(3100);
  await dialog.getByText("না আসা দিনের টাকা কেটে লিখুন").click();
  await expect(salary).toHaveValue("3100");
  await dialog.getByText("না আসা দিনের টাকা কেটে লিখুন").click();
  await click(page, "বেতন লিখে রাখুন");
  await expect(dialog).toBeHidden();
  const people = await call<{ name: string; balance: string; commission_due: string }[]>(page, "GET", "payroll");
  expect(people.find((p) => p.name === "সুমন")).toMatchObject({ balance: `${Number(cut) + 5}.00`, commission_due: "0.00" });
  await page.getByRole("link", { name: /সুমন/ }).click();
  await expect(page.getByText("আসেননি ১")).toBeVisible();
  await expect(page.getByText("এ মাসে বিক্রি করেছেন ৳১০০")).toBeVisible();
});
