/**
 * Exact decimal maths for the screen. Amounts travel as strings and are calculated as whole
 * paisa (1/100) and milli-units (1/1000) in BigInt. The server always recalculates.
 */
const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

export const toEnglishDigits = (text: string) => text.replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)));

/** Turns typed text such as "১,২৫০.৫" into "1250.5", or null when it is not a number. */
export function parseNumber(input: string, decimals = 2): string | null {
  const text = toEnglishDigits(input.trim()).replace(/,/g, "");
  if (!(decimals ? new RegExp(`^(\\d+(\\.\\d{0,${decimals}})?|\\.\\d{1,${decimals}})$`) : /^\d+$/).test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return `${whole.replace(/^0+(?=\d)/, "") || "0"}${fraction ? `.${fraction}` : ""}`;
}

function scaled(value: string, places: number): bigint {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const units = BigInt((whole || "0") + fraction.slice(0, places).padEnd(places, "0"));
  return negative ? -units : units;
}

export const paisa = (amount: string) => scaled(amount, 2);

export function fromPaisa(value: bigint): string {
  const absolute = (value < 0n ? -value : value).toString().padStart(3, "0");
  return `${value < 0n ? "-" : ""}${absolute.slice(0, -2)}.${absolute.slice(-2)}`;
}

/** Price times quantity, rounded half up to the paisa like the server. */
export function lineTotal(price: string, quantity: string): bigint {
  return (paisa(price) * scaled(quantity, 3) + 500n) / 1000n;
}

export const isZero = (value: string) => /^-?0*(\.0*)?$/.test(value);

export function addQuantity(quantity: string, step: number): string {
  const next = scaled(quantity, 3) + BigInt(step) * 1000n;
  return trimQuantity(`${next / 1000n}.${(next % 1000n).toString().padStart(3, "0")}`);
}

/** Adds two signed quantities of up to three decimals. */
export function sumQuantity(a: string, b: string): string {
  const total = scaled(a, 3) + scaled(b, 3);
  const absolute = (total < 0n ? -total : total).toString().padStart(4, "0");
  return trimQuantity(`${total < 0n ? "-" : ""}${absolute.slice(0, -3)}.${absolute.slice(-3)}`);
}

/** Compares two quantities: negative, zero or positive. */
export function compareQuantity(a: string, b: string): number {
  const difference = scaled(a, 3) - scaled(b, 3);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export const trimQuantity = (quantity: string) => (quantity.includes(".") ? quantity.replace(/\.?0+$/, "") : quantity);

/** What the supplier owes for goods sent back: their share of the price paid, from the running total like the server. */
export function landedShare(item: { quantity: string; landed_value: string; returned: string; returned_value: string }, quantity: string): bigint {
  const bought = scaled(item.quantity, 3);
  const after = scaled(item.returned, 3) + scaled(quantity, 3);
  return (2n * paisa(item.landed_value) * after + bought) / (2n * bought) - paisa(item.returned_value);
}
