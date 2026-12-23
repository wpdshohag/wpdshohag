import { describe, expect, it } from "vitest";
import { addQuantity, compareQuantity, fromPaisa, isZero, lineTotal, paisa, parseNumber, trimQuantity } from "./money";

describe("money", () => {
  it("reads Bangla and English numbers", () => {
    expect(parseNumber("১,২৫০.৫০")).toBe("1250.50");
    expect(parseNumber("007")).toBe("7");
    expect(parseNumber(".5")).toBe("0.5");
    expect(parseNumber("12.")).toBe("12");
    expect(parseNumber("1.234")).toBeNull();
    expect(parseNumber("1.234", 3)).toBe("1.234");
    for (const bad of ["", "abc", "-5", "1.2.3", "1e5"]) expect(parseNumber(bad)).toBeNull();
  });

  it("multiplies without floating-point error and rounds half up", () => {
    expect(fromPaisa(lineTotal("1.10", "3"))).toBe("3.30");
    expect(fromPaisa(lineTotal("0.05", "0.5"))).toBe("0.03");
    expect(fromPaisa(lineTotal("133.35", "1.255"))).toBe("167.35");
    expect(fromPaisa(lineTotal("99999999.99", "9999999.999"))).toBe("999999999800000.00");
  });

  it("formats signs and small values", () => {
    expect(fromPaisa(-5n)).toBe("-0.05");
    expect(paisa("-12.5")).toBe(-1250n);
    expect(isZero("0.00")).toBe(true);
    expect(isZero("0.01")).toBe(false);
  });

  it("changes quantities", () => {
    expect(addQuantity("1.250", 1)).toBe("2.25");
    expect(addQuantity("10", 0)).toBe("10");
    expect(trimQuantity("100")).toBe("100");
    expect(trimQuantity("8.000")).toBe("8");
    expect(compareQuantity("10.001", "10")).toBe(1);
  });
});
