export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string[]> = {},
    public details: Record<string, string> = {},
  ) {
    super(message);
  }
}

const SHOP_KEY = "dokanos.shop";
export const currentShop = () => (typeof window === "undefined" ? null : localStorage.getItem(SHOP_KEY));
export const rememberShop = (id: string | null) =>
  id ? localStorage.setItem(SHOP_KEY, id) : localStorage.removeItem(SHOP_KEY);

function csrfToken() {
  const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function api<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const shop = currentShop();
  if (shop) headers["X-Shop-Id"] = shop;

  let response: Response;
  try {
    if (method !== "GET") {
      if (!csrfToken() || retried) await fetch("/sanctum/csrf-cookie");
      headers["X-XSRF-TOKEN"] = csrfToken() ?? "";
      headers["Content-Type"] = "application/json";
    }
    response = await fetch(`/api/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "offline", "Network unavailable");
  }

  if (response.status === 419 && !retried) return api<T>(method, path, body, true);
  if (response.status === 204) return undefined as T;
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const code = json?.code ?? (json?.errors ? "validation" : response.status === 401 ? "signed_out" : response.status === 404 ? "not_found" : "server");
    throw new ApiError(response.status, code, json?.message ?? "", json?.errors, json?.details);
  }
  return json as T;
}

export type Shop = { id: string; name: string; business_type: string; role: string; permissions: string[] };
export type Me = { id: string; name: string; phone: string; language: "bn" | "en"; shops: Shop[] };
export type Page<T, M = object> = { data: T[]; meta: { page: number; pages: number; total: number } & M };
export type Product = {
  id: string; name: string; name_alt: string | null; unit: string; is_active: boolean; category: { id: string; name: string } | null;
  sku: string | null; barcode: string | null; sale_price: string; wholesale_price: string | null; min_stock: string; stock: string;
  stock_value?: string; average_cost?: string;
};
export type Party = { id: string; name: string; phone: string | null; address: string | null; note: string | null; credit_limit?: string | null; balance: string };
export type SaleRow = {
  id: string; number: string; status: "posted" | "reversed"; total: string; paid: string; due: string; occurred_at: string;
  customer: { id: string; name: string } | null; cashier: string; products: string[];
};
export type Sale = SaleRow & {
  subtotal: string; item_discount: string; invoice_discount: string; change: string; cost?: string; customer_phone: string | null;
  shop: { name: string; phone: string | null; address: string | null };
  items: { id: string; name: string; unit: string; quantity: string; unit_price: string; discount: string; line_total: string }[];
  payments: { method: Method; amount: string; reference: string | null }[];
};
export type Method = "cash" | "bkash" | "nagad" | "bank";
export type ProfitLoss = Record<"sales" | "discounts" | "net_sales" | "cost_of_goods" | "gross_profit" | "expenses" | "stock_loss" | "net_profit", string>;
export type Daily = { date: string; net_sales: string; gross_profit: string };
export type Flow = { method: Method; received: string; paid: string };
export type TopProduct = { variant_id: string; name: string; unit: string; quantity: string; amount: string };
