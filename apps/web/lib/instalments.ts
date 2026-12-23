import { fromPaisa } from "./money";

export type Part = { due_on: string; amount: string };

/** The same day of a later month, or its last day when the month is shorter. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
}

/** Splits a due into monthly parts of whole taka. The last part takes what is left over. */
export function monthlyParts(due: bigint, count: number, first: string): Part[] {
  const each = (due / BigInt(count) / 100n) * 100n;
  if (each <= 0n) return [];
  return Array.from({ length: count }, (_, i) => ({ due_on: addMonths(first, i), amount: fromPaisa(i === count - 1 ? due - each * BigInt(count - 1) : each) }));
}
