import { expect, test, type Route } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

/** Both addresses are the same server, as on the host. */
const old = "https://dokanos.floeb.com", home = "https://khatapati.floeb.com", server = "http://127.0.0.1:8100";
/** A page that is left does not wait for its last answers. */
const pass = async (route: Route, url: URL) => { try { await route.fulfill({ response: await route.fetch({ url: server + url.pathname + url.search }) }); } catch { await route.abort().catch(() => {}); } };
test.use({ baseURL: old, serviceWorkers: "block" });

test("the old address keeps a phone until its sales are sent, then leads to the login at the new one", async ({ page, isMobile }) => {
  const phone = isMobile ? "01799000171" : "01799000172";
  let reachable = false, selling = false;
  await page.route(/^https:\/\/(dokanos|khatapati)\.floeb\.com\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/up" && !reachable) return route.abort();
    if (url.pathname === "/api/v1/sales" && route.request().method() === "POST" && !selling) return route.abort();
    await pass(route, url);
  });

  await openShop(page, phone, "রহিম মিয়া");
  await page.goto("/pos");
  await page.getByRole("listitem").getByRole("button", { name: /মিনিকেট চাল/ }).first().click();
  if (isMobile) await click(page, /^বিল/);
  await click(page, "টাকা নিন");
  await click(page, "বিক্রি শেষ করুন");
  await expect(page.getByText("ইন্টারনেট এলে জমা হবে")).toBeVisible();

  // The server can be reached again, but the sale is still only on this phone.
  reachable = true;
  await page.goto("/customers");
  await page.waitForTimeout(12_000);
  expect(page.url()).toBe(`${old}/customers`);

  selling = true;
  await page.goto("/waiting");
  await expect(page).toHaveURL(`${home}/login#moved`, { timeout: 30_000 });
  await expect(page.getByText("DokanOS-এর নতুন নাম Khatapati")).toBeVisible();
  await field(page, "মোবাইল নম্বর").fill(phone);
  await page.locator("input[type=password]").fill(password);
  await click(page, "লগইন");
  await expect(page.getByRole("link", { name: /বাকি/ }).first()).toBeVisible();
  expect(new URL(page.url()).origin).toBe(home);
  expect(await call<object[]>(page, "GET", "sales")).toHaveLength(1);
});

test("a visitor at the old address gets the same page at the new one", async ({ page }) => {
  await page.route(/^https:\/\/(dokanos|khatapati)\.floeb\.com\//, async (route) => {
    const url = new URL(route.request().url());
    await pass(route, url);
  });
  await page.goto("/welcome");
  await expect(page).toHaveURL(`${home}/welcome`);
});

test("the old address keeps its pages while the new one does not open", async ({ page }) => {
  let asked = 0;
  await page.route(/^https:\/\/(dokanos|khatapati)\.floeb\.com\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === home) { asked++; return route.abort("addressunreachable"); }
    await pass(route, url);
  });
  await page.goto("/welcome");
  await expect.poll(() => asked, { timeout: 25_000 }).toBeGreaterThan(1);
  expect(page.url()).toBe(`${old}/welcome`);
});
