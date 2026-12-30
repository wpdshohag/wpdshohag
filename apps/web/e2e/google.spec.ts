import { expect, test, type Page } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

/** Google's script and the server's check of its answer are played by the test. The server's side has its own tests. */
async function google(page: Page) {
  const asked: string[] = [];
  await page.route("**/api/v1/app", (route) => route.fulfill({ json: { data: { version: 1, url: "", token_arrives: false, google: { client_id: "1-test.apps.googleusercontent.com", android: false } } } }));
  await page.route("https://accounts.google.com/gsi/client", (route) => { asked.push("script"); return route.fulfill({ contentType: "text/javascript", body: `
    let options;
    window.google = { accounts: { id: {
      initialize: (o) => { options = o; },
      renderButton: (box) => { const b = document.createElement("button"); b.type = "button"; b.textContent = "Google"; b.onclick = () => options.callback({ credential: "signed-by-google" }); box.append(b); },
    } } };` }); });
  return asked;
}

test("nothing comes from Google until the platform turns it on", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => { if (request.url().includes("google")) outside.push(request.url()); });
  const answered = page.waitForResponse("**/api/v1/app");
  await page.goto("/login");
  await answered;
  await expect(page.getByText("অথবা")).toBeHidden();
  expect(outside).toEqual([]);
});

test("someone new comes with Google, proves a number and needs no password", async ({ page }, info) => {
  const phone = info.project.name === "phone" ? "01755000081" : "01755000084";
  await google(page);
  const sent: Record<string, string>[] = [];
  await page.route("**/api/v1/auth/google", (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 409, json: { code: "google_new", message: "", details: { name: "Rahim Mia" } } })
      : route.fulfill({ status: 422, json: { code: "otp_invalid", message: "" } });
  });
  await page.goto("/signup");
  await click(page, "Google");
  await expect(page.getByRole("heading", { name: "মোবাইল নম্বর দিন" })).toBeVisible();
  await field(page, "মোবাইল নম্বর").fill(phone);
  await click(page, "কোড পাঠান");
  await expect(field(page, "আপনার নাম")).toHaveValue("Rahim Mia");
  await expect(field(page, "পাসওয়ার্ড")).toHaveCount(0);
  await field(page, "৬ সংখ্যার কোড").fill("১২৩৪৫৬");
  await click(page, "লগইন");
  await expect(page.getByRole("alert").filter({ hasText: "কোডটি ভুল" })).toBeVisible();
  expect(sent[1]).toEqual({ phone, code: "123456", credential: "signed-by-google", nonce: sent[0].nonce, name: "Rahim Mia" });
});

test("a known Google account opens the shop, and the settings connect one", async ({ page }, info) => {
  const phone = info.project.name === "phone" ? "01755000082" : "01755000083";
  await google(page);
  await openShop(page, phone, "রহিম মিয়া");
  const me = await call(page, "GET", "auth/me");
  let linked: Record<string, string> = {};
  await page.route("**/api/v1/auth/google", (route) => {
    if (route.request().method() === "PUT") linked = route.request().postDataJSON();
    return route.fulfill({ json: { data: { ...me, google: "rahim@example.test" } } });
  });
  await page.goto("/login");
  await click(page, "Google");
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/settings");
  await click(page, "Google যুক্ত করুন");
  await field(page, "পাসওয়ার্ড").fill(password);
  await page.getByRole("dialog").getByRole("button", { name: "Google", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(linked).toMatchObject({ credential: "signed-by-google", password });
});

test("the client ID is set from the panel", async ({ page }) => {
  await page.goto("/admin/login");
  await field(page, "ইমেইল").fill("admin@example.test");
  await field(page, "পাসওয়ার্ড").fill("admin-e2e-2026");
  await page.getByRole("button", { name: /ঢুকুন|লগইন|সাইন ইন/ }).click();
  await page.waitForURL(/\/admin\/?$/);
  await page.goto("/admin/settings");
  await field(page, /^Client ID/).fill("GOCSPX-secret");
  await click(page, "Google সেভ করুন");
  await expect(page.getByText(/শেষ হয় .apps.googleusercontent.com/)).toBeVisible();
  await field(page, /^Client ID/).fill("1234-abc.apps.googleusercontent.com");
  await click(page, "Google সেভ করুন");
  await expect.poll(() => call<{ google: { client_id: string } | null }>(page, "GET", "app").then((d) => d.google?.client_id)).toBe("1234-abc.apps.googleusercontent.com");
  await field(page, /^Client ID/).fill("");
  await click(page, "Google সেভ করুন");
  await expect.poll(() => call<{ google: unknown }>(page, "GET", "app").then((d) => d.google)).toBeNull();
});
