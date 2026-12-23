import { expect, test } from "vitest";
import { ApiError, type Me, type Party, type Product, type Shop } from "../api";
import { applyQueue, findLocalCustomers, findLocalProducts, localSale } from "./local";
import type { QueuedSale, SaleBody, Snapshot } from "./store";
import { judge } from "./sync";

const product = (id: string, more: Partial<Product> = {}): Product => ({ id, product_id: id, base_name: id, label: null, tracks_expiry: false, tracks_serials: false, warranty_months: null, name: id, name_alt: null, unit: "kg", is_active: true, category: null, sku: null, barcode: null, sale_price: "102.00", wholesale_price: null, min_stock: "0", stock: "10.000", ...more });
const party = (id: string, phone: string | null, balance = "0.00"): Party => ({ id, name: id, phone, address: null, note: null, balance });
const me = { id: "u", name: "Rahim" } as Me;
const shop = { id: "s", name: "Rahim Store" } as Shop;
const body = (more: Partial<SaleBody> = {}): SaleBody => ({ client_id: "00000000-0000-4000-8000-0000000abcde", customer_id: null, invoice_discount: "0", items: [{ variant_id: "rice", quantity: "1.5", unit_price: "102.00" }], payments: [], ...more });
const names = new Map([["rice", product("rice")]]);
const queued = (sale: SaleBody, customer: Party | null, more: Partial<QueuedSale> = {}): QueuedSale => ({ id: sale.client_id, userId: "u", shopId: "s", soldAt: "2026-01-01T00:00:00Z", body: sale, view: localSale(sale, "2026-01-01T00:00:00Z", { me, shop, customer, names }), state: "pending", ...more });
const snapshot: Snapshot = { key: "u:s", at: 0, shop: { name: "Rahim Store", phone: null, address: null }, products: [product("rice"), product("oil", { name_alt: "Soybean", barcode: "890" })], customers: [party("Karim", "01712345678", "100.00")], categories: [] };

test("products and customers are found on the device like on the server", () => {
  expect(findLocalProducts(snapshot.products, "soy", "", 5).map((p) => p.id)).toEqual(["oil"]);
  expect(findLocalProducts(snapshot.products, "890", "", 5)).toHaveLength(1);
  expect(findLocalCustomers(snapshot.customers, "০১৭১২")).toHaveLength(1);
});

test("waiting sales lower the stock and raise the Baki that the till shows", () => {
  const karim = snapshot.customers[0];
  const rows = [
    queued(body({ customer_id: "Karim" }), karim),
    queued(body({ client_id: "2", new_customer: { name: "Rina", phone: "01799999999" } }), party("01799999999", "01799999999")),
    queued(body({ client_id: "3" }), null, { state: "synced" }),
    queued(body({ client_id: "4" }), null, { shopId: "other" }),
  ];
  const view = applyQueue(snapshot, rows);
  expect(view.products[0].stock).toBe("7");
  expect(view.customers.map((c) => [c.name, c.balance])).toEqual([["Rina", "153.00"], ["Karim", "253.00"]]);
  expect(snapshot.products[0].stock).toBe("10.000");
});

test("the local receipt gives change from cash only and keeps the rest as Baki", () => {
  const paid = localSale(body({ invoice_discount: "3", payments: [{ method: "bkash", amount: "100" }, { method: "cash", amount: "100" }] }), "2026-01-01T00:00:00Z", { me, shop, customer: null, names });
  expect(paid).toMatchObject({ total: "150.00", paid: "150.00", due: "0.00", change: "50.00", payments: [{ method: "bkash", amount: "100.00" }, { method: "cash", amount: "50.00" }] });
  const due = localSale(body({ payments: [{ method: "cash", amount: "53" }] }), "2026-01-01T00:00:00Z", { me, shop, customer: snapshot.customers[0], names });
  expect(due).toMatchObject({ paid: "53.00", due: "100.00", change: "0.00" });
});

test("an offline receipt carries the serial number, the warranty and the instalments", () => {
  const phone = new Map([["phone", product("phone", { unit: "pc", warranty_months: 12 })]]);
  const sale = localSale(body({ items: [{ variant_id: "phone", quantity: "1", unit_price: "900", serials: ["A1"] }], instalments: [{ due_on: "2026-02-01", amount: "900.00" }] }), "2026-01-01T20:00:00Z", { me, shop, customer: snapshot.customers[0], names: phone });
  // Sold after midnight in Dhaka.
  expect(sale.items[0]).toMatchObject({ serials: ["A1"], warranty_until: "2027-01-02" });
  expect(sale.instalments).toEqual([{ position: 1, due_on: "2026-02-01", amount: "900.00", paid: "0.00" }]);
});

test("only a clear refusal of the sale itself takes it out of the waiting line", () => {
  expect(judge(null)).toBe("synced");
  for (const [status, code] of [[0, "offline"], [500, "server"], [401, "signed_out"], [419, "server"], [429, "too_many_requests"], [403, "password_change_required"]] as const) expect(judge(new ApiError(status, code, ""))).toBe("wait");
  expect(judge(new TypeError("broken"))).toBe("wait");
  expect(judge(new ApiError(422, "validation", ""))).toBe("failed");
  expect(judge(new ApiError(409, "idempotency_conflict", ""))).toBe("failed");
});
