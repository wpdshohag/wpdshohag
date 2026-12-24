"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { trimQuantity } from "./money";
import { words, type Language } from "./words";

export type { Language };
const ZONE = "Asia/Dhaka";

function build(language: Language) {
  const locale = language === "bn" ? "bn-BD" : "en-IN";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const exact = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short", ...(language === "bn" && { numberingSystem: "beng" }) });
  const fullDay = new Intl.DateTimeFormat(locale, { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
  const shortDay = new Intl.DateTimeFormat(language === "bn" ? "bn-BD" : "en-GB", { timeZone: ZONE, day: "2-digit", month: "2-digit", year: "numeric" });
  const longDay = new Intl.DateTimeFormat(locale, { timeZone: ZONE, weekday: "long", day: "numeric", month: "long" });
  const month = new Intl.DateTimeFormat(locale, { timeZone: ZONE, month: "long", year: "numeric" });
  const time = new Intl.DateTimeFormat(locale, { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" });
  /** People say "রাত ৮:৪৫", not "৮:৪৫ PM". */
  const partOfDay = (date: Date) => {
    const h = Number(hour.format(date));
    return h < 4 ? "রাত" : h < 6 ? "ভোর" : h < 12 ? "সকাল" : h < 15 ? "দুপুর" : h < 18 ? "বিকাল" : h < 20 ? "সন্ধ্যা" : "রাত";
  };

  const count = (value: string | number) => number.format(value as Intl.StringNumericLiteral);
  /** Whole taka stay short; paisa appear only when there are any. Strings are formatted exactly. */
  const money = (value: string) => {
    const negative = value.startsWith("-");
    const absolute = value.replace("-", "") as Intl.StringNumericLiteral;
    return `${negative ? "−" : ""}৳${(/\.(?!0*$)/.test(absolute) ? exact : whole).format(absolute)}`;
  };
  const said = words(language, { count, money });
  return {
    ...said, language, money, count,
    /** For columns that already say "in taka": always two decimals and no sign. */
    amount: (value: string) => exact.format(value as Intl.StringNumericLiteral),
    quantity: (value: string) => count(trimQuantity(value)),
    day: (iso: string) => day.format(new Date(iso.length === 10 ? `${iso}T12:00:00+06:00` : iso)),
    /** With the year, for dates that may be far away. */
    fullDay: (date: string) => fullDay.format(new Date(date.length === 10 ? `${date}T12:00:00+06:00` : date)),
    /** 23/12/2026, for narrow columns on paper. */
    shortDay: (date: string) => shortDay.format(new Date(date.length === 10 ? `${date}T12:00:00+06:00` : date)),
    /** From "2026-12". */
    month: (value: string) => month.format(new Date(`${value}-15T12:00:00+06:00`)),
    longDay: (iso: string) => longDay.format(new Date(iso.length === 10 ? `${iso}T12:00:00+06:00` : iso)),
    time: (iso: string) => {
      const date = new Date(iso);
      if (language === "en") return time.format(date);
      const clock = time.formatToParts(date).filter((p) => p.type === "hour" || p.type === "minute").map((p) => p.value).join(":");
      return `${partOfDay(date)} ${clock}`;
    },
  };
}

/** Government forms are in Bangla whatever language the person works in. */
export const bangla = build("bn");

export type I18n = ReturnType<typeof build> & { setLanguage: (language: Language) => void };
const Context = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("bn");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice exists only in the browser
    if (localStorage.getItem("dokanos.language") === "en") setLanguage("en");
  }, []);
  const value = useMemo(() => ({
    ...build(language),
    setLanguage: (next: Language) => {
      localStorage.setItem("dokanos.language", next);
      document.documentElement.lang = next;
      setLanguage(next);
    },
  }), [language]);
  return <Context value={value}>{children}</Context>;
}

export function useI18n() {
  const value = useContext(Context);
  if (!value) throw new Error("useI18n needs I18nProvider");
  return value;
}
