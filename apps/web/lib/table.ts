import { parseNumber } from "./money";

/** Reads rows copied from a spreadsheet (tabs) or a CSV file (commas or semicolons), with quoted cells. */
export function parseTable(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const head = text.slice(0, (text + "\n").indexOf("\n"));
  const mark = head.includes("\t") ? "\t" : head.split(";").length > head.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => { row.push(cell.trim()); cell = ""; if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (c === mark) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

/** Saves rows as a file that Excel opens. Text that starts like a formula would run there, so it gets a quote in front. */
export function saveTable(name: string, rows: readonly (readonly string[])[]) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([`\uFEFF${toCsv(rows)}`], { type: "text/csv;charset=utf-8" }));
  link.download = `${name}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export const toCsv = (rows: readonly (readonly string[])[]) => rows.map((row) => row.map((cell) => {
  const safe = /^[=+\-@\t\r]/.test(cell) && !/^-?\d+(\.\d+)?$/.test(cell) ? `'${cell}` : cell;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}).join(",")).join("\r\n");

export type ImportKind = "products" | "customers" | "suppliers";
export const FIELDS: Record<ImportKind, readonly string[]> = {
  products: ["name", "sale_price", "unit", "opening_stock", "purchase_cost", "category", "barcode", "min_stock", "name_alt"],
  customers: ["name", "phone", "opening_balance", "address", "credit_limit", "note"],
  suppliers: ["name", "phone", "opening_balance", "address", "note"],
};
export const NEEDED: Record<ImportKind, readonly string[]> = { products: ["name", "sale_price"], customers: ["name"], suppliers: ["name"] };

/** Column names people really use, from our own export, common English sheets and Bangla ones. */
const NAMES: Record<string, string[]> = {
  name: ["name", "product", "product name", "item", "item name", "customer", "customer name", "supplier", "supplier name", "নাম", "পণ্য", "পণ্যের নাম", "ক্রেতা", "কাস্টমার", "মহাজন"],
  sale_price: ["sale price", "selling price", "price", "sell price", "mrp", "বিক্রির দাম", "বিক্রয় মূল্য", "দাম"],
  unit: ["unit", "একক", "ইউনিট"],
  opening_stock: ["stock", "opening stock", "quantity", "qty", "স্টক", "পরিমাণ", "মজুদ"],
  purchase_cost: ["cost", "purchase cost", "purchase price", "buy price", "buying price", "কেনা দাম", "ক্রয় মূল্য"],
  category: ["category", "ধরন", "ক্যাটাগরি"], barcode: ["barcode", "code", "বারকোড"], min_stock: ["min stock", "minimum stock", "alert", "সতর্কতা"],
  name_alt: ["name alt", "english name", "অন্য নাম", "ইংরেজি নাম"], phone: ["phone", "mobile", "mobile number", "phone number", "মোবাইল", "মোবাইল নম্বর", "ফোন"],
  opening_balance: ["due", "balance", "payable", "opening balance", "baki", "বাকি", "দেনা", "পাওনা"], address: ["address", "ঠিকানা"], credit_limit: ["credit limit", "limit", "বাকির সীমা"], note: ["note", "নোট"],
};
const tidy = (text: string) => text.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

/** The field each column seems to hold, or "" when its name is unknown. */
export function guessColumns(kind: ImportKind, header: string[]): string[] {
  const used = new Set<string>();
  return header.map((title) => {
    const field = FIELDS[kind].find((f) => !used.has(f) && NAMES[f].includes(tidy(title))) ?? "";
    used.add(field);
    return field;
  });
}

const UNITS: Record<string, string[]> = {
  pc: ["pc", "pcs", "piece", "pieces", "পিস", "টি"], kg: ["kg", "কেজি", "kilogram"], g: ["g", "gm", "gram", "গ্রাম"], litre: ["litre", "liter", "l", "ltr", "লিটার"], metre: ["metre", "meter", "m", "মিটার"],
  packet: ["packet", "pack", "pkt", "প্যাকেট"], dozen: ["dozen", "ডজন"], box: ["box", "বক্স", "বাক্স"], sack: ["sack", "bag", "বস্তা"],
};
const NUMBERS: Record<string, number> = { sale_price: 2, purchase_cost: 2, opening_stock: 3, min_stock: 3, opening_balance: 2, credit_limit: 2 };

/** One API row. Text that is not a number is passed on as it is, so the server can name the mistake. */
export function toRecord(kind: ImportKind, cells: string[], columns: string[]): Record<string, string> {
  const record: Record<string, string> = kind === "products" ? { unit: "pc" } : {};
  columns.forEach((field, index) => {
    const value = cells[index] ?? "";
    if (!field || !value) return;
    if (field in NUMBERS) {
      const plain = value.replace(/^(৳|tk\.?|bdt)\s*/i, "").replace(/\s*(৳|tk\.?|taka|টাকা|\/-)$/i, "");
      record[field] = parseNumber(plain, NUMBERS[field]) ?? value;
    } else if (field === "unit") record.unit = Object.keys(UNITS).find((unit) => UNITS[unit].includes(tidy(value))) ?? value;
    else record[field] = value;
  });
  return record;
}
