"use client";

import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

export type Column = { key: string; label: string; value: number; text: string };

/**
 * One series of columns. Hover, tap or keyboard focus reads one; otherwise the last one is read. Heights come from
 * rounded numbers, so "text" and "reading" carry the exact amounts.
 */
export function Columns({ title, points, reading, whole, short, ticks = 7, children }: {
  title: ReactNode; points: Column[]; reading: (index: number) => ReactNode; whole?: boolean; short?: boolean; ticks?: number; children?: ReactNode;
}) {
  const { count } = useI18n();
  const [picked, setPicked] = useState<number | null>(null);
  const last = points.length - 1;
  const chosen = picked !== null && picked <= last ? picked : null;
  const top = niceTop(Math.max(...points.map((p) => p.value), 0), whole);
  const every = Math.ceil(points.length / ticks);
  const everyNarrow = every * 2; // That many labels do not fit across a phone.

  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        {title}
        <span aria-live="polite" className="num text-ink-2">{reading(chosen ?? last)}</span>
      </figcaption>
      <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3" onMouseLeave={() => setPicked(null)}>
        <div className={clsx("num relative text-right text-sm text-ink-3", whole ? "w-7" : "w-12")}>
          <span className="absolute top-0 right-0 -translate-y-1/2">{count(top)}</span>
          <span className="absolute top-1/2 right-0 -translate-y-1/2">{count(top / 2)}</span>
          <span className="absolute right-0 bottom-0 translate-y-1/2">{count(0)}</span>
        </div>
        <div className={clsx("relative flex items-stretch border-b border-line-strong", short ? "h-32" : "h-44")}>
          <span className="absolute inset-x-0 top-0 border-t border-line" />
          <span className="absolute inset-x-0 top-1/2 border-t border-line" />
          {points.map((point, index) => (
            <button key={point.key} type="button" aria-label={`${point.label}: ${point.text}`}
              className="group relative flex min-w-0 flex-1 items-end justify-center px-px"
              onMouseEnter={() => setPicked(index)} onFocus={() => setPicked(index)} onBlur={() => setPicked(null)} onClick={() => setPicked(index)}>
              <span className={clsx("w-full max-w-6 rounded-t-[4px] bg-brand", chosen !== null && chosen !== index && "opacity-45")}
                style={{ height: point.value > 0 ? `max(2px, ${(point.value / top) * 100}%)` : 0 }} />
            </button>
          ))}
        </div>
        <span />
        <div className="mt-1.5 flex text-sm text-ink-3">
          {points.map((point, index) => <span key={point.key} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">{(last - index) % every === 0 && <span className={clsx("num", (last - index) % everyNarrow !== 0 && "max-sm:hidden", index === last && "max-sm:-translate-x-3")}>{point.label}</span>}</span>)}
        </div>
      </div>
      {children}
    </figure>
  );
}

/** Every value of a chart as a table, for those who cannot or do not want to point at columns. */
export function ChartTable({ label, head, rows }: { label: string; head: string[]; rows: { key: string; cells: string[] }[] }) {
  return (
    <details className="mt-3">
      <summary className="inline-block min-h-8 text-ink-2 underline underline-offset-4">{label}</summary>
      <table className="mt-2 w-full">
        <thead className="text-left text-sm text-ink-2"><tr>{head.map((name, i) => <th key={name} className={clsx("font-medium", i > 0 && "text-right")}>{name}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.key} className="border-t border-line">{row.cells.map((cell, i) => <td key={i} className={i > 0 ? "num text-right" : "py-1.5"}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}

/** A round number above the highest column. Things that cannot be halved get an even one. */
function niceTop(max: number, whole?: boolean) {
  if (max <= 0) return whole ? 2 : 100;
  const unit = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 4, 6, 8, 10].map((n) => n * unit).find((n) => n >= max) ?? 10 * unit;
  return whole ? Math.max(2, top) : top;
}
