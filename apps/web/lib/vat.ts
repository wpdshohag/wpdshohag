import { dhakaDate } from "./date";

export type NoteItem = { name: string; unit: string; quantity: string; unit_price: string; amount: string };
export type CreditNote = { number: string; issued_at: string; reason: string | null; total: string; vat: string; items: NoteItem[] };
export type Buyer = Record<"name" | "address" | "vat_number" | "national_id" | "destination", string | null>;
export type VatPapers = {
  number: string; issued_at: string; sale: { id: string; number: string }; cancelled: boolean;
  seller: { name: string; vat_number: string | null; address: string | null; signer_name: string | null; signer_title: string | null };
  buyer: Buyer; value: string; vat: string; total: string; credit_notes: CreditNote[];
  items: { name: string; unit: string; quantity: string; unit_price: string; value: string; vat_rate: string; vat: string; total: string }[];
};
export type VatReturn = Record<"output" | "credit" | "purchase_returns" | "credit_notes" | "net" | "surplus" | "payable" | "owed_before" | "paid" | "owed_after", string> & {
  supplies: { note: number; rate: string; value: string; vat: string }[]; purchases: { note: number; value: string; vat: string }[]; sales_without_vat: number;
};
type Bill = { id: string; number: string; date: string; total: string; name: string | null; address: string | null; party_id: string | null };
export type LargeBills = { purchases: Bill[]; sales: Bill[] };
export type RegisterPage = { id: string; name: string; unit: string; opening: string; arrived: string; gone: string; closing: string };
type Person = { name: string | null; address: string | null; party_id: string | null };
export type Register = {
  name: string; unit: string; opening: { quantity: string; value: string }; closing: { quantity: string; value: string };
  rows: {
    id: string; type: string; at: string; reason: string | null; note: string | null; opening_quantity: string; opening_value: string; in_quantity: string | null; in_value: string | null;
    seller: Person | null; bill: { number: string; date: string } | null; out_quantity: string | null; out_value: string | null; vat: string | null;
    buyer: Person | null; invoice: { number: string; at: string } | null; closing_quantity: string; closing_value: string;
  }[];
};

/** Above this value the invoice must name the buyer with address and BIN. */
export const NAMED_BUYER_ABOVE = 25_000;

export type Span = "month" | "quarter";
/** The month, or the three months from July, October, January or April, some steps away from today. */
export function taxPeriod(span: Span, back: number, today = dhakaDate()) {
  const [year, month] = today.split("-").map(Number);
  const length = span === "quarter" ? 3 : 1;
  const first = month - 1 - ((month - 1) % length) - back * length;
  const iso = (m: number, day: number) => new Date(Date.UTC(year, m, day)).toISOString().slice(0, 10);
  return { from: iso(first, 1), to: iso(first + length, 0) };
}
