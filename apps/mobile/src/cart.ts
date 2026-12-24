import type { Method, Party, Product } from "@web/api";
import type { SaleBody } from "@web/offline/model";
import { addQuantity, compareQuantity, isZero, lineTotal, paisa, parseNumber } from "@web/money";

/** A line typed as an amount has a product that exists only on this bill. */
export type CartLine = { product: Product; quantity: string; typed?: boolean; serials?: string[] };
/** The unfinished bill. Its ID goes with the sale, so sending it twice still makes one sale. */
export type Cart = { clientId: string; lines: CartLine[]; discount: string; customer: Party | null };

export const emptyCart = (clientId: string): Cart => ({ clientId, lines: [], discount: "", customer: null });
export const isBlank = (cart: Cart) => cart.lines.length === 0 && !cart.customer && cart.discount === "";

export const typedProduct = (id: string, name: string, price: string): Product => ({
  id, product_id: "", base_name: name, label: null, tracks_expiry: false, tracks_serials: false, warranty_months: null, name, name_alt: null, unit: "pc", is_active: true, category: null, sku: null, barcode: null, sale_price: price, wholesale_price: null, min_stock: "0", stock: "0",
});

export const amountOf = (line: CartLine) => parseNumber(line.quantity, 3) ?? "0";

/** A phone found by its IMEI brings that number along. Scanning the same one twice changes nothing. */
export function addProduct(lines: CartLine[], product: Product, serial?: string): CartLine[] {
  const line = lines.find((l) => l.product.id === product.id);
  if (!line) return [...lines, { product, quantity: "1", serials: serial ? [serial] : [] }];
  const serials = line.serials ?? [];
  if (serial && serials.includes(serial)) return lines;
  // The number may belong to a piece that is already counted on the bill.
  const counted = !!serial && compareQuantity(amountOf(line), String(serials.length)) > 0;
  return lines.map((l) => (l === line ? { ...l, quantity: counted ? line.quantity : addQuantity(amountOf(line), 1), serials: serial ? [...serials, serial] : serials } : l));
}

/** One step up or down. Going below one takes the line off the bill. */
export function step(lines: CartLine[], id: string, by: 1 | -1): CartLine[] {
  return lines.flatMap((line) => {
    if (line.product.id !== id) return [line];
    if (by < 0 && compareQuantity(amountOf(line), "1") <= 0) return [];
    return [{ ...line, quantity: addQuantity(amountOf(line), by) }];
  });
}

export const setSerials = (lines: CartLine[], id: string, serials: string[]): CartLine[] => lines.map((line) => (line.product.id !== id ? line
  : { ...line, serials, quantity: compareQuantity(String(serials.length), amountOf(line)) > 0 ? String(serials.length) : line.quantity }));

/** Pieces with their own number need one number each. */
export const serialsFit = (line: CartLine) => !line.product.tracks_serials || compareQuantity(amountOf(line), String(line.serials?.length ?? 0)) === 0;

export function sums(cart: Cart) {
  const subtotal = cart.lines.reduce((sum, line) => sum + lineTotal(line.product.sale_price, amountOf(line)), 0n);
  const discount = cart.discount === "" ? "0" : parseNumber(cart.discount);
  const total = subtotal - paisa(discount ?? "0");
  const badDiscount = discount === null || total < 0n;
  return { subtotal, discount: discount ?? "0", total, badDiscount, ready: cart.lines.length > 0 && !badDiscount && cart.lines.every((line) => !isZero(amountOf(line)) && serialsFit(line)) };
}

/** What the server is asked to record. */
export function saleBody(cart: Cart, payment: { method: Method; amount: string; cash: string; reference: string; dueDate: string; sellers: boolean; seller: string }): SaleBody {
  const { discount, total } = sums(cart);
  const { customer } = cart;
  const due = total - paisa(payment.amount) - paisa(payment.cash);
  return {
    client_id: cart.clientId, ...(payment.sellers && { seller_id: payment.seller || null }), customer_id: customer?.draft ? null : customer?.id ?? null, invoice_discount: discount,
    ...(customer?.draft && { new_customer: { name: customer.name, phone: customer.phone! } }),
    ...(due > 0n && payment.dueDate && { due_date: payment.dueDate }),
    items: cart.lines.map((line) => ({
      variant_id: line.typed ? null : line.product.id, ...(line.typed && { name: line.product.name }), quantity: amountOf(line), unit_price: line.product.sale_price,
      ...(!!line.serials?.length && { serials: line.serials }),
    })),
    payments: [
      ...(isZero(payment.amount) ? [] : [{ method: payment.method, amount: payment.amount, reference: payment.method === "cash" ? null : payment.reference || null }]),
      ...(isZero(payment.cash) ? [] : [{ method: "cash", amount: payment.cash }]),
    ],
  };
}
