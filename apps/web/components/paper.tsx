"use client";

import type { ReactNode } from "react";
import type { Letterhead } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { PaperLogo } from "./shop-profile";

/** A full page for the printer with the shop's name on top: quotation, delivery note or stock transfer. */
export function Paper({ shop, title, number, date, facts, children, signatures }: {
  shop: Letterhead; title: string; number: string; date: string; facts: [string, ReactNode][]; children: ReactNode; signatures?: [string, string];
}) {
  const { fullDay } = useI18n();
  return (
    <article className="paper mx-4 max-w-3xl border border-line-strong bg-white px-6 py-7 text-[#17191c] sm:px-10 lg:mx-8">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 border-b-2 border-current pb-4">
        <div className="flex min-w-0 items-start gap-4">
          <PaperLogo className="h-18 max-w-32 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-2xl leading-tight font-bold">{shop.name}{shop.branch && `, ${shop.branch}`}</h2>
            {shop.address && <p>{shop.address}</p>}
            {shop.phone && <p className="num">{shop.phone}</p>}
            {shop.vat_number && <p className="num">BIN: {shop.vat_number}</p>}
          </div>
        </div>
        <div className="sm:text-right"><p className="text-xl font-semibold">{title}</p><p className="num">{number}</p><p className="num">{fullDay(date)}</p></div>
      </header>
      <dl className="grid gap-x-8 gap-y-2 py-4 sm:grid-cols-2 print:grid-cols-2">
        {facts.map(([label, value]) => <div key={label}><dt className="text-sm opacity-70">{label}</dt><dd className="font-medium">{value}</dd></div>)}
      </dl>
      {children}
      {signatures && <div className="mt-20 flex justify-between gap-10 text-sm">{signatures.map((label) => <p key={label} className="w-48 border-t border-current pt-1 text-center">{label}</p>)}</div>}
    </article>
  );
}

export const paperCell = "border-b border-current/25 py-2";
