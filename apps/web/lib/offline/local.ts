import type { Me, Method, Party, Product, Sale, Shop } from "../api";
import { ApiError, isUnreachable } from "../errors";
import { fromPaisa, isZero, lineTotal, paisa, sumQuantity, toEnglishDigits } from "../money";
import { dhakaDate } from "../date";
import { addMonths } from "../instalments";
import { snapshotKey, type QueuedSale, type SaleBody, type Snapshot } from "./model";

const has = (value: string | null | undefined, search: string) => !!value && value.toLowerCase().includes(search);

export function findLocalProducts(products: Product[], search: string, category: string, limit: number): Product[] {
  const wanted = search.toLowerCase();
  return products.filter((p) => (!category || p.category?.id === category)
    && (!wanted || has(p.name, wanted) || has(p.name_alt, wanted) || has(p.sku, wanted) || has(p.barcode, wanted))).slice(0, limit);
}

export function findLocalCustomers(customers: Party[], search: string): Party[] {
  const wanted = search.toLowerCase();
  const digits = toEnglishDigits(wanted);
  return customers.filter((c) => !wanted || has(c.name, wanted) || has(c.phone, digits)).slice(0, 20);
}

/** The copied lists after the sales that the server has not counted yet. */
export function applyQueue(snapshot: Snapshot, queue: QueuedSale[]): Snapshot {
  const waiting = queue.filter((sale) => sale.state !== "synced" && snapshotKey(sale) === snapshot.key);
  const sold = new Map<string, string>();
  const owed = new Map<string, bigint>();
  const added = new Map<string, Party>();
  for (const { body, view } of waiting) {
    for (const item of body.items) if (item.variant_id) sold.set(item.variant_id, sumQuantity(sold.get(item.variant_id) ?? "0", `-${item.quantity}`));
    const customer = body.customer_id ?? body.new_customer?.phone;
    if (customer) owed.set(customer, (owed.get(customer) ?? 0n) + paisa(view.due));
    if (body.new_customer && !snapshot.customers.some((c) => c.phone === body.new_customer!.phone)) added.set(body.new_customer.phone, draftCustomer(body.new_customer));
  }
  return {
    ...snapshot,
    products: snapshot.products.map((p) => (sold.has(p.id) ? { ...p, stock: sumQuantity(p.stock, sold.get(p.id)!) } : p)),
    customers: [...added.values(), ...snapshot.customers].map((c) => {
      const due = (owed.get(c.id) ?? 0n) + (c.phone && c.phone !== c.id ? owed.get(c.phone) ?? 0n : 0n);
      return due ? { ...c, balance: fromPaisa(paisa(c.balance) + due) } : c;
    }),
  };
}

export const draftCustomer = ({ name, phone }: { name: string; phone: string }): Party => ({ id: phone, name, phone, address: null, note: null, balance: "0.00", draft: true });

/** The receipt of a sale that only this device knows. The server recalculates every amount when it arrives. */
export function localSale(body: SaleBody, soldAt: string, context: { me: Me; shop: Shop; details?: Sale["shop"]; customer: Party | null; names: Map<string, { name: string; unit: string; warranty_months?: number | null }> }): Sale {
  const items = body.items.map((item, index) => {
    const known = item.variant_id ? context.names.get(item.variant_id) : undefined;
    return {
      id: String(index), name: known?.name ?? item.name ?? "", unit: known?.unit ?? "pc", quantity: item.quantity, unit_price: item.unit_price,
      discount: "0.00", line_total: fromPaisa(lineTotal(item.unit_price, item.quantity)), returned: "0.000",
      serials: item.serials ?? [], warranty_until: known?.warranty_months ? addMonths(dhakaDate(0, soldAt), known.warranty_months) : null,
    };
  });
  const subtotal = items.reduce((sum, item) => sum + paisa(item.line_total), 0n);
  const total = subtotal - paisa(body.invoice_discount);
  const given = body.payments.reduce((sum, payment) => sum + paisa(payment.amount), 0n);
  const change = given > total ? given - total : 0n;
  let extra = change;
  return {
    id: `local:${body.client_id}`, number: `OFF-${body.client_id.slice(-5).toUpperCase()}`, status: "posted", occurred_at: soldAt,
    subtotal: fromPaisa(subtotal), item_discount: "0.00", invoice_discount: fromPaisa(paisa(body.invoice_discount)), total: fromPaisa(total),
    paid: fromPaisa(given - change), due: fromPaisa(total > given ? total - given : 0n), change: fromPaisa(change),
    customer: context.customer && { id: context.customer.id, name: context.customer.name }, customer_phone: context.customer?.phone ?? null,
    cashier: context.me.name, products: items.map((item) => item.name), items,
    // Change comes out of the cash, as on the server.
    payments: [...body.payments].reverse().map((payment) => {
      const back = payment.method === "cash" ? (extra < paisa(payment.amount) ? extra : paisa(payment.amount)) : 0n;
      extra -= back;
      return { method: payment.method as Method, amount: fromPaisa(paisa(payment.amount) - back), reference: payment.reference ?? null };
    }).filter((payment) => !isZero(payment.amount)).reverse(),
    shop: context.details ?? { name: context.shop.name, phone: null, address: null },
    instalments: (body.instalments ?? []).map((part, index) => ({ ...part, position: index + 1, paid: "0.00" })),
    returns: [], synced_at: null, flags: [], reviewed_at: null,
  };
}

export type Verdict = "synced" | "failed" | "wait";
/** Only a clear answer about the sale itself may take it out of the queue. */
export function judge(error: unknown): Verdict {
  if (!error) return "synced";
  if (!(error instanceof ApiError) || isUnreachable(error)) return "wait";
  if (error.status >= 500 || [401, 408, 419, 429].includes(error.status) || error.code === "password_change_required") return "wait";
  return "failed";
}
