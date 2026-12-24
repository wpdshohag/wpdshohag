import { trimQuantity } from "@web/money";
import { words, type Language } from "@web/words";

/**
 * Numbers and dates written the way the browser writes them, without Intl. What Intl knows of Bangla differs between phones,
 * and amounts would pass through floating point. test/format.test.ts compares both.
 */
const DIGITS = "০১২৩৪৫৬৭৮৯";
const MONTHS = {
  bn: ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const SHORT = {
  bn: ["জানু", "ফেব", "মার্চ", "এপ্রি", "মে", "জুন", "জুল", "আগ", "সেপ", "অক্টো", "নভে", "ডিসে"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"],
};
const WEEKDAYS = {
  bn: ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

/** 1234567 becomes 12,34,567, as lakh and crore are written. */
const group = (whole: string) => whole.replace(/^0+(?=\d)/, "").replace(/(\d)(?=(\d\d)+\d$)/g, "$1,");

/** A moment on the clock of Bangladesh. The parts are read as UTC after the shift. */
const inDhaka = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : new Date(iso).getTime() + 6 * 3_600_000);

export function build(language: Language) {
  const local = (text: string) => (language === "bn" ? text.replace(/\d/g, (digit) => DIGITS[Number(digit)]) : text);
  /** A count or quantity with at most three decimals. */
  const count = (value: string | number) => {
    const [, sign, whole, fraction = ""] = /^(-?)(\d*)(?:\.(\d*))?$/.exec(String(value)) ?? ["", "", "0"];
    const rest = fraction.slice(0, 3).replace(/0+$/, "");
    return local(`${sign}${group(whole || "0")}${rest && `.${rest}`}`);
  };
  /** Whole taka stay short; paisa appear only when there are any. */
  const money = (value: string) => {
    const [whole, fraction = ""] = value.replace("-", "").split(".");
    return `${value.startsWith("-") ? "−" : ""}৳${local(group(whole || "0") + (/[1-9]/.test(fraction) ? `.${fraction.slice(0, 2).padEnd(2, "0")}` : ""))}`;
  };
  const day = (iso: string) => { const d = inDhaka(iso); return `${local(String(d.getUTCDate()))} ${SHORT[language][d.getUTCMonth()]}`; };
  return {
    ...words(language, { count, money }), language, count, money, day,
    quantity: (value: string) => count(trimQuantity(value)),
    /** With the year, for dates that may be far away. */
    fullDay: (iso: string) => `${day(iso)}${language === "bn" ? "," : ""} ${local(String(inDhaka(iso).getUTCFullYear()))}`,
    longDay: (iso: string) => { const d = inDhaka(iso); return `${WEEKDAYS[language][d.getUTCDay()]}${language === "bn" ? "" : ","} ${local(String(d.getUTCDate()))} ${MONTHS[language][d.getUTCMonth()]}`; },
    time: (iso: string) => {
      const d = inDhaka(iso);
      const h = d.getUTCHours();
      const clock = local(`${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")}`);
      if (language === "en") return `${clock} ${h < 12 ? "am" : "pm"}`;
      // People say "রাত ৮:৪৫", not "৮:৪৫ PM".
      return `${h < 4 ? "রাত" : h < 6 ? "ভোর" : h < 12 ? "সকাল" : h < 15 ? "দুপুর" : h < 18 ? "বিকাল" : h < 20 ? "সন্ধ্যা" : "রাত"} ${clock}`;
    },
  };
}
