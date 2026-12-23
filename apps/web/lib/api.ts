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

/** Each shop remembers which of its branches is open on this device. */
const branchKey = (shop: string) => `dokanos.branch.${shop}`;
export const currentBranch = (shop: string | null) => (typeof window === "undefined" || !shop ? null : localStorage.getItem(branchKey(shop)));
export const rememberBranch = (shop: string, id: string | null) =>
  id ? localStorage.setItem(branchKey(shop), id) : localStorage.removeItem(branchKey(shop));

function placeHeaders(shop: string | null, branch: string | null = currentBranch(shop)) {
  return { ...(shop && { "X-Shop-Id": shop }), ...(shop && branch && { "X-Branch-Id": branch }) };
}

function csrfToken() {
  const match = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** True when the answer never came. The request may still have reached the server. */
export const isUnreachable = (error: unknown) => error instanceof ApiError && error.code === "offline";

type Connection = { online: boolean; since: number };
let connection: Connection = { online: true, since: 0 };
const watchers = new Set<() => void>();
export const getConnection = () => connection;
export const watchConnection = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };
function report(online: boolean) {
  if (connection.online && online) return;
  const changed = connection.online !== online;
  connection = { online, since: Date.now() };
  if (changed) watchers.forEach((watcher) => watcher());
}

/** Right after a failure nobody should wait for another timeout. */
export const failedJustNow = () => !connection.online && Date.now() - connection.since < 15_000;

/** Without a shop the open shop and branch are meant. With a shop, a branch left out is the main one. */
type Options = { shop?: string; branch?: string | null; timeout?: number };

export async function api<T>(method: string, path: string, body?: unknown, options: Options = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...(options.shop ? placeHeaders(options.shop, options.branch ?? null) : placeHeaders(currentShop())) };

  let response: Response;
  try {
    const signal = AbortSignal.timeout(options.timeout ?? 30_000);
    if (method !== "GET") {
      if (!csrfToken() || retried) await fetch("/sanctum/csrf-cookie", { signal });
      headers["X-XSRF-TOKEN"] = csrfToken() ?? "";
      // The browser itself names the type of a form with a file.
      if (!(body instanceof FormData)) headers["Content-Type"] = "application/json";
    }
    response = await fetch(`/api/v1/${path}`, { method, headers, signal, body: body === undefined || body instanceof FormData ? body : JSON.stringify(body) });
  } catch {
    report(false);
    throw new ApiError(0, "offline", "Network unavailable");
  }
  // A gateway answers these when the application itself could not be reached.
  if ([502, 503, 504].includes(response.status)) {
    report(false);
    throw new ApiError(response.status, "offline", "Server unavailable");
  }
  report(true);

  if (response.status === 419 && !retried) return api<T>(method, path, body, options, true);
  if (response.status === 204) return undefined as T;
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const code = json?.code ?? (json?.errors ? "validation" : response.status === 401 ? "signed_out" : response.status === 404 ? "not_found" : response.status === 413 ? "backup_too_large" : "server");
    throw new ApiError(response.status, code, json?.message ?? "", json?.errors, json?.details);
  }
  return json as T;
}

/** Saves a file the server writes. The shop header rules out a plain link. */
export async function download(path: string) {
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, { headers: { Accept: "application/json", ...placeHeaders(currentShop()) } });
  } catch {
    throw new ApiError(0, "offline", "Network unavailable");
  }
  if (!response.ok) throw new ApiError(response.status, (await response.json().catch(() => null))?.code ?? "server", "");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = response.headers.get("Content-Disposition")?.match(/filename="?([^";]+)/)?.[1] ?? "dokanos.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export type Branch = { id: string; name: string };
/** The branches are the ones this person may open. */
export type Shop = { id: string; name: string; business_type: string; role: string; permissions: string[]; branches?: Branch[];
  /** Closed books of the same shop, from before it started again. */
  earlier?: string[] };
export type Letterhead = { name: string; phone: string | null; address: string | null; vat_number?: string | null; branch?: string | null };
export type Me = { id: string; name: string; phone: string; language: "bn" | "en"; must_change_password: boolean; shops: Shop[]; invitations: { shop_id: string; name: string; role: string }[] };
export type Page<T, M = object> = { data: T[]; meta: { page: number; pages: number; total: number } & M };
export type Product = {
  id: string; product_id: string; base_name: string; label: string | null; tracks_expiry: boolean; tracks_serials: boolean; warranty_months: number | null;
  name: string; name_alt: string | null; unit: string; is_active: boolean; category: { id: string; name: string } | null;
  vat_rate?: string | null;
  sku: string | null; barcode: string | null; sale_price: string; wholesale_price: string | null; min_stock: string; stock: string;
  stock_value?: string; average_cost?: string; elsewhere?: { id: string; name: string; quantity: string }[];
};
export type Party = { id: string; name: string; phone: string | null; address: string | null; note: string | null; credit_limit?: string | null; balance: string; due_date?: string | null; last_reminded_at?: string | null; draft?: boolean; vat_number?: string | null; national_id?: string | null };
export type SaleRow = {
  id: string; number: string; status: "posted" | "reversed"; total: string; paid: string; due: string; occurred_at: string;
  customer: { id: string; name: string } | null; cashier: string; products: string[]; branch?: Branch;
};
export type Sale = SaleRow & {
  subtotal: string; item_discount: string; invoice_discount: string; change: string; vat?: string; vat_invoice_number?: string | null; cost?: string; customer_phone: string | null;
  seller?: string | null; shop: Letterhead; delivery?: Delivery | null;
  items: { id: string; name: string; unit: string; quantity: string; unit_price: string; discount: string; line_total: string; returned: string; serials: string[]; warranty_until: string | null }[];
  payments: { method: Method; amount: string; reference: string | null }[];
  returns: { id: string; number: string; total: string; credited: string; refunded: string; method: Method; restocked: boolean; reason: string; occurred_at: string; user: string; serials: string[] }[];
  instalments: Instalment[];
  synced_at: string | null; flags: Flag[]; reviewed_at: string | null;
};
export type DeliveryStatus = "packed" | "sent" | "delivered" | "settled" | "returned" | "cancelled";
export type Delivery = {
  id: string; sale_id: string; courier: string; tracking: string | null; recipient: string; phone: string; address: string; note: string | null; cod_amount: string; status: DeliveryStatus;
  sent_at: string | null; delivered_at: string | null; closed_at: string | null; created_at: string; sale?: { number: string; total: string };
};
export type Instalment = { position: number; due_on: string; amount: string; paid: string };
export type Plan = {
  sale_id: string; number: string; occurred_at: string; customer_id: string; customer: string; phone: string | null; parts: number;
  total: string; remaining: string; overdue: string; due_now: string; next: Instalment | null; schedule: Instalment[];
};
export type ShopDetails = {
  name: string; business_type: string; phone: string | null; address: string | null; allow_negative_stock: boolean; cashier_discount_limit: string;
  auto_reminders: boolean; assistant_enabled: boolean; letterhead: Letterhead; vat_rate: string | null; vat_number: string | null; vat_signer_name: string | null; vat_signer_title: string | null; sms: boolean;
  plan: { id: string; name_bn: string; name_en: string; features: string[]; status: PlanStatus; ends_at: string | null };
};
export type PlanStatus = "trial" | "active" | "grace" | "ended" | "free";
export type Flag = { code: string } & Record<string, string>;
export type Method = "cash" | "bkash" | "nagad" | "bank";
export type ProfitLoss = Record<"sales" | "discounts" | "returns" | "net_sales" | "cost_of_goods" | "gross_profit" | "expenses" | "stock_loss" | "cash_difference" | "net_profit" | "uncosted_sales", string>;
export type Daily = { date: string; net_sales: string; gross_profit: string };
export type Flow = { method: Method; received: string; paid: string };
export type TopProduct = { variant_id: string; name: string; unit: string; quantity: string; amount: string };
