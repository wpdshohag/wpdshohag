import { expect, test, type Page } from "@playwright/test";
import { call, click, field, openShop, password } from "./helpers";

/** A picture as large as a phone takes them, drawn by the browser itself. */
const drawLogo = (page: Page, type: string, colour: string) => page.evaluate(([type, colour]) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 2400, height: 1600 });
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = colour;
  pen.beginPath();
  pen.arc(1200, 800, 700, 0, 7);
  pen.fill();
  return canvas.toDataURL(type).split(",")[1];
}, [type, colour]).then((data) => Buffer.from(data, "base64"));

test("an owner finds the shop's profile, gives it a logo, and the receipt carries it, also without internet", async ({ page, context }, info) => {
  const phone = info.project.name === "phone";
  await openShop(page, phone ? "01755000171" : "01755000172", "রহিম মিয়া");
  await page.goto("/");
  if (phone) await click(page, "আরও");
  await page.getByRole("link", { name: phone ? /দোকানের লোগো ও প্রোফাইল/ : /^রহিম স্টোর/ }).click();

  const profile = page.locator("#profile");
  const chooser = page.locator("[data-logo-file]");
  await expect(profile.getByRole("button", { name: "লোগো দিন" }).last()).toBeVisible();
  await chooser.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(profile.getByRole("alert")).toContainText("এই ছবি নেওয়া গেল না");
  await chooser.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await drawLogo(page, "image/png", "#f0600e") });
  await expect(profile.locator("img")).toHaveAttribute("src", /^data:image\/png/);
  expect(await profile.locator("img").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([512, 341]);
  const first = await profile.locator("img").getAttribute("src");
  await chooser.setInputFiles({ name: "logo.jpg", mimeType: "image/jpeg", buffer: await drawLogo(page, "image/jpeg", "#123456") });
  await expect(profile.locator("img")).not.toHaveAttribute("src", first!);
  await expect(profile.locator("img")).toHaveAttribute("src", /^data:image\/jpeg/);

  await field(page, /^দোকানের নাম/).fill("রহিম সুপার স্টোর");
  await field(page, /^ঠিকানা/).fill("মিরপুর ১০, ঢাকা");
  await click(page, "প্রোফাইল সেভ করুন");
  await expect(page.getByText("সেভ হয়েছে").first()).toBeVisible();
  await click(page, "নিজের নাম বদলান");
  await page.getByRole("dialog").getByLabel(/^নাম/).fill("আব্দুর রহিম");
  await page.getByRole("dialog").getByRole("button", { name: "সেভ করুন" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("আব্দুর রহিম").last()).toBeVisible();

  const [rice] = await call<{ id: string }[]>(page, "GET", "products");
  const sale = await call<{ id: string }>(page, "POST", "sales", { client_id: crypto.randomUUID(), items: [{ variant_id: rice.id, quantity: "1", unit_price: "100" }], payments: [{ method: "cash", amount: "100" }] });
  await page.goto(`/sales/view?id=${sale.id}`);
  const receipt = page.locator("article.receipt");
  await expect(receipt.locator("[data-shop-logo]")).toBeVisible();
  await expect(receipt).toContainText("রহিম সুপার স্টোর");
  await expect(receipt).toContainText("মিরপুর ১০, ঢাকা");
  await expect(receipt).toContainText("আব্দুর রহিম");
  // The picture is already on this device, so opening the shop again asks for nothing.
  const asked: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("/shop/logo")) asked.push(request.url()); });
  await page.reload();
  await expect(receipt.locator("[data-shop-logo]")).toBeVisible();
  expect(asked).toEqual([]);

  // A cashier sees the logo and cannot change the shop.
  const other = await context.browser()!.newContext({ baseURL: info.project.use.baseURL, locale: "bn-BD" });
  const till = await other.newPage();
  const number = phone ? "01855000171" : "01855000172";
  await call(page, "POST", "employees", { name: "করিম", phone: number, password, role: "cashier" });
  await till.goto("/login");
  await call(till, "POST", "auth/login", { phone: number, password });
  await call(till, "POST", "auth/change-password", { current: password, password: `${password}-2` });
  await till.goto("/settings");
  await expect(till.getByRole("button", { name: "নিজের নাম বদলান" })).toBeVisible();
  await expect(till.locator("#profile")).toHaveCount(0);
  await other.close();

  await page.goto("/settings");
  await click(page, "লোগো সরান");
  await page.getByRole("dialog").getByRole("button", { name: "লোগো সরান" }).click();
  await expect(profile.locator("img")).toHaveCount(0);
  await click(page, "লগআউট");
  await expect(page).toHaveURL(/login/);
  expect(await page.evaluate(() => localStorage.getItem("dokanos.logo"))).toBeNull();
});
