import { expect, test } from "vitest";
import { toCsv } from "./table";
import { taxPeriod } from "./vat";

test("tax periods follow the calendar in Bangladesh", () => {
  expect(taxPeriod("month", 0, "2026-12-23")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(taxPeriod("month", 10, "2026-12-23")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  expect(taxPeriod("month", 1, "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(taxPeriod("quarter", 0, "2026-08-31")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  expect(taxPeriod("quarter", 1, "2027-02-01")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
});

test("a saved table keeps names whole and never runs a formula", () => {
  expect(toCsv([["রহিম, \"বড়\"", "=1+1", "-12.50"], ["a\nb", "", "x"]])).toBe('"রহিম, ""বড়""",\'=1+1,-12.50\r\n"a\nb",,x');
});
