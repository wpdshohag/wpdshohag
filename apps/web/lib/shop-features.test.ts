import { expect, test } from "vitest";
import { barcode, isEan13 } from "./barcode";
import { addMonths, monthlyParts } from "./instalments";
import { landedShare, parseNumber } from "./money";

const bars = (code: string) => barcode(code)!.map((width, i) => (i % 2 ? "0" : "1").repeat(width)).join("");

test("an EAN-13 code is drawn as the standard describes", () => {
  expect(isEan13("5901234123457")).toBe(true);
  expect(isEan13("5901234123458")).toBe(false);
  expect(bars("5901234123457")).toBe("10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101");
});

test("any other code becomes Code 128 with its check letter", () => {
  // This drawing was read back by the ZXing decoder, as were codes covering every sign of set B.
  expect(bars("PJJ123C")).toBe("1101001000011101110110101101110001011011100010011100110110011100101100101110010001000110111010001101100011101011");
  expect(barcode("চাল")).toBeNull();
});

test("a count takes whole numbers only", () => {
  expect([parseNumber("১২", 0), parseNumber("", 0), parseNumber("1.5", 0)]).toEqual(["12", null, null]);
});

test("a due is split into months without losing a poisha", () => {
  const parts = monthlyParts(1_000_050n, 3, "2026-01-31");
  expect(parts).toEqual([{ due_on: "2026-01-31", amount: "3333.00" }, { due_on: "2026-02-28", amount: "3333.00" }, { due_on: "2026-03-31", amount: "3334.50" }]);
  expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  expect(monthlyParts(200n, 3, "2026-01-01")).toEqual([]);
});

test("the value of goods sent back is worked out like on the server", () => {
  const item = { quantity: "3.000", landed_value: "100.00", returned: "0.000", returned_value: "0.00" };
  expect(landedShare(item, "1")).toBe(3333n);
  expect(landedShare({ ...item, returned: "1.000", returned_value: "33.33" }, "1")).toBe(3334n);
  expect(landedShare({ ...item, returned: "2.000", returned_value: "66.67" }, "1")).toBe(3333n);
});
