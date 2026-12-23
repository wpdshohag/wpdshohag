import { expect, test } from "vitest";
import { guessColumns, parseTable, toRecord } from "./table";

test("cells copied from a spreadsheet and CSV files are read the same way", () => {
  expect(parseTable("নাম\tদাম\r\nচাল\t৭০\r\n\r\n")).toEqual([["নাম", "দাম"], ["চাল", "৭০"]]);
  expect(parseTable('\uFEFFname,price\n"Rice, ""Miniket""",70\n"two\nlines",5')).toEqual([["name", "price"], ['Rice, "Miniket"', "70"], ["two\nlines", "5"]]);
  expect(parseTable("a;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]]);
  expect(parseTable("")).toEqual([]);
});

test("known column names are recognised once", () => {
  expect(guessColumns("products", ["পণ্যের নাম", "Selling Price", "Qty", "Colour", "price"])).toEqual(["name", "sale_price", "opening_stock", "", ""]);
  expect(guessColumns("customers", ["name", "phone", "address", "due"])).toEqual(["name", "phone", "address", "opening_balance"]);
});

test("Bangla digits, taka signs and unit names are understood, and mistakes are kept visible", () => {
  expect(toRecord("products", ["চাল", "৳ ১,২৫০.৫", "কেজি", "x"], ["name", "sale_price", "unit", "opening_stock"])).toEqual({ name: "চাল", sale_price: "1250.5", unit: "kg", opening_stock: "x" });
  expect(toRecord("products", ["Soap", "40/-"], ["name", "sale_price"])).toEqual({ name: "Soap", sale_price: "40", unit: "pc" });
});
