/** Barcodes as a row of bar and space widths, counted in modules and starting with a bar. No library is needed for two simple symbols. */
const LEFT = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function isEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return [...code].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

function ean13(code: string): number[] {
  const digits = [...code].map(Number);
  const widths = (text: string) => [...text].map(Number);
  const left = digits.slice(1, 7).flatMap((digit, i) => widths(PARITY[digits[0]][i] === "L" ? LEFT[digit] : [...LEFT[digit]].reverse().join("")));
  return [1, 1, 1, ...left, 1, 1, 1, 1, 1, ...digits.slice(7).flatMap((digit) => widths(LEFT[digit])), 1, 1, 1];
}

const CODE128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 "
  + "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 "
  + "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 "
  + "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 "
  + "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 "
  + "114131 311141 411131 211412 211214 211232").split(" ");

/** Code 128, set B: any printable English letter, digit or sign. */
function code128(text: string): number[] {
  const values = [104, ...[...text].map((letter) => letter.charCodeAt(0) - 32)];
  const check = values.reduce((sum, value, i) => sum + value * Math.max(i, 1), 0) % 103;
  return [...[...values, check].flatMap((value) => [...CODE128[value]].map(Number)), 2, 3, 3, 1, 1, 1, 2];
}

/** Null when a scanner could not read the text as a barcode. */
export function barcode(text: string): number[] | null {
  if (isEan13(text)) return ean13(text);
  return /^[\x20-\x7e]{1,40}$/.test(text) ? code128(text) : null;
}
