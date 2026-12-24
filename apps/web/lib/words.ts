import type { Flag } from "./api";
import { ApiError } from "./errors";
import { trimQuantity } from "./money";
import { strings, type StringKey } from "./strings";

export type Language = "bn" | "en";
export type Values = Record<string, string | number>;

/** Sentences of the interface. The browser and the phone app write numbers in their own way, so those come from outside. */
export function words(language: Language, { count, money }: { count: (value: string | number) => string; money: (value: string) => string }) {
  const index = language === "bn" ? 0 : 1;
  const t = (key: StringKey, values?: Values) =>
    strings[key][index].replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = values?.[name] ?? "";
      return typeof value === "number" ? count(value) : value;
    });

  return {
    t,
    /** What was sold, in one line: the first two names and how many more. */
    products: (names: string[]) => names.slice(0, 2).join(", ") + (names.length > 2 ? ` ${t("sales.more", { count: names.length - 2 })}` : ""),
    /** Known units are translated; anything else a shop typed is shown as it is. */
    unit: (unit: string) => (`unit.${unit}` in strings ? t(`unit.${unit}` as StringKey) : unit),
    errorText: (error: unknown) => {
      if (!(error instanceof ApiError)) return t("error.server");
      const key = `error.${error.code}` as StringKey;
      return key in strings ? t(key, spell(error.details)) : t("error.server");
    },
    /** What an offline sale broke, as a sentence for the owner. */
    flagText: ({ code, ...details }: Flag) => {
      const key = `flag.${code}` as StringKey;
      return key in strings ? t(key, spell(details)) : code;
    },
  };

  function spell(details: Record<string, string>): Values {
    return Object.fromEntries(Object.entries(details).map(([name, value]) => [
      name,
      name === "limit" && "what" in details ? count(value) : ["price", "sold_price", "limit", "balance", "due", "allowed", "given", "owed", "gross", "most"].includes(name) ? money(value) : ["available", "sold", "limit_percent", "expired", "needed"].includes(name) ? count(trimQuantity(value)) : name === "what" && `limit.${value}` in strings ? t(`limit.${value}` as StringKey) : name === "status" && `serial.${value}` in strings ? t(`serial.${value}` as StringKey) : value,
    ]));
  }
}
