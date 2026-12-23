import localFont from "next/font/local";

/*
 * Anek Bangla, in the three parts its package ships. The first two are asked for before the page is drawn, and text waits
 * for them. With "swap", every load drew the page in the wider system font first, so headings visibly shrank.
 * The option values must be written out: Next.js reads them without running this file.
 */
const bengali = localFont({
  src: "../node_modules/@fontsource-variable/anek-bangla/files/anek-bangla-bengali-wght-normal.woff2",
  variable: "--font-bengali", weight: "100 800", display: "block", preload: true, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1" }],
});
const latin = localFont({
  src: "../node_modules/@fontsource-variable/anek-bangla/files/anek-bangla-latin-wght-normal.woff2",
  variable: "--font-latin", weight: "100 800", display: "block", preload: true, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD" }],
});
const latinExt = localFont({
  src: "../node_modules/@fontsource-variable/anek-bangla/files/anek-bangla-latin-ext-wght-normal.woff2",
  variable: "--font-latin-ext", weight: "100 800", display: "block", preload: false, adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF" }],
});

export const fontVariables = `${bengali.variable} ${latin.variable} ${latinExt.variable}`;
