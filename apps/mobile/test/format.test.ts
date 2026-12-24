import { expect, test } from "vitest";
import { build } from "../src/format";

const zone = { timeZone: "Asia/Dhaka" } as const;
const moments = ["2026-01-01T00:00:00Z", "2026-02-28T17:59:00Z", "2026-02-28T18:00:00Z", "2026-07-15T06:05:00Z", "2026-09-30T23:30:00Z", "2026-12-24T14:45:00Z"];

test.each([["bn", "bn-BD"], ["en", "en-IN"]] as const)("%s amounts and dates read as in the browser", (language, locale) => {
  const own = build(language);
  const number = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options);
  for (const value of ["0", "7", "999", "1000", "99999", "100000", "1234567", "98765432", "12.5", "1234.050", "0.125"]) {
    expect(own.quantity(value)).toBe(number({ maximumFractionDigits: 3 }).format(Number(value)));
  }
  for (const value of ["0.00", "5.00", "1250.50", "100000.05", "12345678.00"]) {
    expect(own.money(value)).toBe(`৳${number(value.endsWith(".00") ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2 }).format(Number(value))}`);
  }
  const bangla = language === "bn" ? { numberingSystem: "beng" } : {};
  for (const moment of moments) {
    const date = new Date(moment);
    expect(own.day(moment)).toBe(new Intl.DateTimeFormat(locale, { ...zone, ...bangla, day: "numeric", month: "short" }).format(date));
    expect(own.fullDay(moment)).toBe(new Intl.DateTimeFormat(locale, { ...zone, day: "numeric", month: "short", year: "numeric" }).format(date));
    expect(own.longDay(moment)).toBe(new Intl.DateTimeFormat(locale, { ...zone, weekday: "long", day: "numeric", month: "long" }).format(date));
  }
});

test("an amount too large for a float stays exact, and a debt keeps its sign", () => {
  expect(build("en").money("90071992547409931.25")).toBe("৳90,07,19,92,54,74,09,931.25");
  expect(build("bn").money("-1200.00")).toBe("−৳১,২০০");
});

test("the time names the part of the day", () => {
  expect(build("bn").time("2026-12-24T14:45:00Z")).toBe("রাত ৮:৪৫");
  expect(build("en").time("2026-12-24T18:05:00Z")).toBe("12:05 am");
  expect(build("bn").day("2026-12-24")).toBe("২৪ ডিসে");
});
