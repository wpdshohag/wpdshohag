"use client";

import { useState } from "react";
import type { Daily } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Net sales per day, one series. Hover, tap or keyboard focus reads one day; a table holds every value. */
export function DailyChart({ days, title }: { days: Daily[]; title: string }) {
  const { t, money, day, count } = useI18n();
  const [picked, setPicked] = useState<number | null>(null);
  const values = days.map((d) => Number(d.net_sales)); // Bar heights only; amounts are always shown from the exact string.
  const top = niceTop(Math.max(...values, 0));
  const shown = days[picked ?? days.length - 1];
  const every = Math.ceil(days.length / 7);
  const everyNarrow = every * 2; // Seven dates do not fit across a phone.

  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span className="text-lg font-semibold">{title}</span>
        <span aria-live="polite" className="num text-ink-2">
          {day(shown.date)}: <strong className="font-semibold text-ink">{money(shown.net_sales)}</strong>, {t("home.profit_day")} {money(shown.gross_profit)}
        </span>
      </figcaption>
      <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3" onMouseLeave={() => setPicked(null)}>
        <div className="num relative w-10 text-right text-sm text-ink-3">
          <span className="absolute top-0 right-0 -translate-y-1/2">{count(top)}</span>
          <span className="absolute top-1/2 right-0 -translate-y-1/2">{count(top / 2)}</span>
          <span className="absolute right-0 bottom-0 translate-y-1/2">{count(0)}</span>
        </div>
        <div className="relative flex h-44 items-stretch border-b border-line-strong">
          <span className="absolute inset-x-0 top-0 border-t border-line" />
          <span className="absolute inset-x-0 top-1/2 border-t border-line" />
          {days.map((d, index) => (
            <button key={d.date} type="button" aria-label={`${day(d.date)}: ${money(d.net_sales)}`}
              className="group relative flex min-w-0 flex-1 items-end justify-center px-px"
              onMouseEnter={() => setPicked(index)} onFocus={() => setPicked(index)} onBlur={() => setPicked(null)} onClick={() => setPicked(index)}>
              <span className={`w-full max-w-6 rounded-t-[4px] bg-green ${picked !== null && picked !== index ? "opacity-45" : ""}`}
                style={{ height: values[index] > 0 ? `max(2px, ${(values[index] / top) * 100}%)` : 0 }} />
            </button>
          ))}
        </div>
        <span />
        <div className="mt-1.5 flex text-sm text-ink-3">
          {days.map((d, index) => <span key={d.date} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">{(days.length - 1 - index) % every === 0 && <span className={`num ${(days.length - 1 - index) % everyNarrow ? "max-sm:hidden" : ""} ${index === days.length - 1 ? "max-sm:-translate-x-3" : ""}`}>{day(d.date)}</span>}</span>)}
        </div>
      </div>
      <details className="mt-3">
        <summary className="inline-block min-h-8 text-ink-2 underline underline-offset-4">{t("home.table")}</summary>
        <table className="mt-2 w-full">
          <thead className="text-left text-sm text-ink-2"><tr><th className="font-medium">{t("common.date")}</th><th className="text-right font-medium">{t("home.sales")}</th><th className="text-right font-medium">{t("home.profit_day")}</th></tr></thead>
          <tbody>{days.map((d) => <tr key={d.date} className="border-t border-line"><td className="py-1.5">{day(d.date)}</td><td className="num text-right">{money(d.net_sales)}</td><td className="num text-right">{money(d.gross_profit)}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

function niceTop(max: number) {
  if (max <= 0) return 100;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 6, 8, 10].map((n) => n * unit).find((n) => n >= max) ?? 10 * unit;
}
