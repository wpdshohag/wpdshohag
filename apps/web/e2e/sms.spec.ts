import { expect, test } from "@playwright/test";
import { click, field } from "./helpers";

test("the first panel account and the SMS account are set from the panel", async ({ page }) => {
  // The server's side has its own tests. Here its answers are played back, so no other test loses its on-screen codes.
  let sms = { connected: false, provider: null as string | null, typed_here: false, key_end: null as string | null, sender: null as string | null };
  let saved: Record<string, unknown> = {};
  await page.route("**/api/v1/admin/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1/admin/", "");
    if (path === "setup") saved = request.postDataJSON();
    if (path === "settings/sms" && request.method() === "PUT") { saved = request.postDataJSON(); sms = { connected: true, provider: "bulksmsbd", typed_here: true, key_end: "9876", sender: "8809617000000" }; }
    const data = { me: { id: "1", name: "Shohag", email: "a@example.test" }, setup: { id: "1", name: "Shohag", email: "a@example.test" }, "settings/sms/balance": { balance: "42.65" }, "settings/sms/test": { status: "failed", error: "provider_1032" } }[path]
      ?? { bkash: null, nagad: null, support_phone: null, support_email: null, plans: [], sms };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/admin/setup#one-time-code");
  await field(page, "নাম").fill("Shohag");
  await field(page, "ইমেইল").fill("a@example.test");
  await field(page, "পাসওয়ার্ড").fill("a-long-password");
  await click(page, "অ্যাকাউন্ট খুলুন");
  await expect(page.getByRole("heading", { name: "SMS ও মোবাইলের কোড" })).toBeVisible();
  expect(saved.code).toBe("one-time-code");

  await field(page, "API key").fill("key-ending-9876");
  await field(page, "Sender ID").fill("8809617000000");
  await click(page, "SMS সেভ করুন");
  await expect(page.getByText("শেষ চার অক্ষর 9876")).toBeVisible();
  expect(saved).toEqual({ provider: "bulksmsbd", key: "key-ending-9876", sender: "8809617000000" });
  await expect(page.getByText("৳৪২.৬৫")).toBeVisible();
  await field(page, /^পরীক্ষা করুন/).fill("01712345678");
  await click(page, "SMS পাঠান");
  await expect(page.getByText(/IP White List/)).toBeVisible();
});

test("a second code can be asked for only after a minute", async ({ page }) => {
  await page.clock.install();
  let asked = 0;
  await page.route("**/api/v1/auth/otp", (route) => { asked++; return route.fulfill({ json: { data: { expires_in: 300, test_code: null } } }); });
  await page.goto("/signup");
  await field(page, "মোবাইল নম্বর").fill("01712345678");
  await click(page, "কোড পাঠান");
  await expect(page.getByRole("button", { name: /সেকেন্ড পর/ })).toBeDisabled();
  for (let second = 0; second < 61; second++) await page.clock.runFor(1000);
  await click(page, "কোড আসেনি? আবার পাঠান");
  await expect.poll(() => asked).toBe(2);
  await expect(page.getByRole("button", { name: /সেকেন্ড পর/ })).toBeDisabled();
});
