import { toEnglishDigits } from "./money";

/** 01XXXXXXXXX for any common way of writing a Bangladeshi mobile number, or null. The server applies the same rule. */
export function normalizePhone(input: string): string | null {
  const digits = toEnglishDigits(input).replace(/\D/g, "").replace(/^(00)?88(?=01)/, "");
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}
