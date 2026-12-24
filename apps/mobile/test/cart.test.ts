import { expect, test } from "vitest";
import type { Party } from "@web/api";
import { addProduct, emptyCart, saleBody, serialsFit, step, sums, typedProduct, type Cart } from "../src/cart";

const rice = { ...typedProduct("rice", "Rice", "65.50"), unit: "kg" };
const phone = { ...typedProduct("phone", "Phone", "12000.00"), tracks_serials: true };
const paid = { method: "cash" as const, amount: "0", cash: "0", reference: "", dueDate: "", sellers: false, seller: "" };
const cart = (change: Partial<Cart>): Cart => ({ ...emptyCart("c1"), ...change });

test("the total is exact to the paisa and a discount may not pass it", () => {
  const lines = [{ product: rice, quantity: "1.250" }];
  expect(sums(cart({ lines })).total).toBe(8188n);
  expect(sums(cart({ lines, discount: "81.88" }))).toMatchObject({ total: 0n, ready: true });
  expect(sums(cart({ lines, discount: "81.89" }))).toMatchObject({ badDiscount: true, ready: false });
  expect(sums(cart({ lines, discount: "x" })).ready).toBe(false);
  expect(sums(cart({ lines: [{ product: rice, quantity: "0" }] })).ready).toBe(false);
});

test("pressing a product again adds one, and one less than one removes it", () => {
  const twice = addProduct(addProduct([], rice), rice);
  expect(twice).toHaveLength(1);
  expect(sums(cart({ lines: twice })).total).toBe(13100n);
  expect(step(step(twice, "rice", -1), "rice", -1)).toEqual([]);
});

test("a piece with its own number needs that number, and scanning it twice counts once", () => {
  expect(serialsFit(addProduct([], phone)[0])).toBe(false);
  const scanned = addProduct(addProduct([], phone, "IMEI1"), phone, "IMEI1");
  expect(scanned).toMatchObject([{ quantity: "1", serials: ["IMEI1"] }]);
  expect(addProduct(addProduct([], phone), phone, "IMEI1")).toMatchObject([{ quantity: "1", serials: ["IMEI1"] }]);
});

test("the request holds only what was paid, and a due date only when there is a due", () => {
  const customer = { id: "p1", name: "Karim" } as Party;
  const bill = cart({ customer, lines: [{ product: rice, quantity: "2" }, { product: typedProduct("t", "Tea", "10"), quantity: "1", typed: true }] });
  const split = saleBody(bill, { ...paid, method: "bkash", amount: "100", cash: "20", reference: "TX1", dueDate: "2027-01-05" });
  expect(split).toMatchObject({ client_id: "c1", customer_id: "p1", due_date: "2027-01-05", payments: [{ method: "bkash", amount: "100", reference: "TX1" }, { method: "cash", amount: "20" }] });
  expect(split.items[1]).toMatchObject({ variant_id: null, name: "Tea" });
  const full = saleBody(bill, { ...paid, amount: "141", dueDate: "2027-01-05" });
  expect(full).not.toHaveProperty("due_date");
  expect(full.payments).toHaveLength(1);
});
