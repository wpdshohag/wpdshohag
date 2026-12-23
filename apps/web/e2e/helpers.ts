import type { Page } from "@playwright/test";

export const password = "khata-2026-test";
export const field = (page: Page, label: string | RegExp) => page.getByLabel(label, { exact: typeof label === "string" });
export const click = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();

/** A request as the signed-in person, to set the scene without clicking through screens another test covers. */
export function call<T = Record<string, unknown>>(page: Page, method: string, path: string, body?: object): Promise<T> {
  return page.evaluate(async ([method, path, body]) => {
    const token = () => decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? "");
    if (!token()) await fetch("/sanctum/csrf-cookie");
    const response = await fetch(`/api/v1/${path}`, {
      method: method as string, body: body ? JSON.stringify(body) : undefined,
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-XSRF-TOKEN": token(), "X-Shop-Id": localStorage.getItem("dokanos.shop") ?? "" },
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`);
    return json?.data;
  }, [method, path, body] as const) as Promise<T>;
}

/** An owner with an open shop and one product: 20 kg of rice that cost 80 and sells at 100. */
export async function openShop(page: Page, phone: string, name: string) {
  await page.goto("/login");
  const { test_code: code } = await call<{ test_code: string }>(page, "POST", "auth/otp", { phone, purpose: "register" });
  await call(page, "POST", "auth/register", { phone, code, name, password });
  const shop = await call<{ id: string }>(page, "POST", "shops", { name: "রহিম স্টোর", business_type: "grocery", opening_cash: "500" });
  await page.evaluate((id) => localStorage.setItem("dokanos.shop", id), shop.id);
  await call(page, "POST", "products", { name: "মিনিকেট চাল", unit: "kg", sale_price: "100", opening_stock: "20", purchase_cost: "80", barcode: "8901234" });
  return shop.id;
}
