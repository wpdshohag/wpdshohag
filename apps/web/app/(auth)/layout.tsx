"use client";

import type { ReactNode } from "react";
import { Wordmark } from "@/components/logo";
import { useI18n } from "@/lib/i18n";

export default function AuthLayout({ children }: { children: ReactNode }) {
  const { t, language, setLanguage } = useI18n();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-h-dvh flex-col">
        <header className="under-awning relative px-3 pt-2 pb-5 lg:px-12 lg:pt-5 lg:before:hidden"><div className="glass flex h-13 items-center justify-between rounded-lg pr-1 pl-3.5">
          <Wordmark />
          <button type="button" className="min-h-11 px-2 font-medium text-ink" onClick={() => setLanguage(language === "bn" ? "en" : "bn")}>
            {language === "bn" ? "English" : "বাংলা"}
          </button>
        </div></header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 py-8 sm:px-0">{children}</main>
      </div>
      <SampleKhata title={t("app.tagline")} />
    </div>
  );
}

/** Shows the worked Baki example from the product brief. It is an illustration, marked as such. */
function SampleKhata({ title }: { title: string }) {
  const { t, money, language } = useI18n();
  const rows = [
    { label: t("customer.opening"), amount: "1000", balance: "1000" },
    { label: t("entry.sale"), amount: "500", balance: "1500" },
    { label: t("entry.collection"), amount: "-300", balance: "1200" },
  ];
  return (
    <aside className="relative isolate hidden flex-col justify-center px-14 lg:flex">
      <div aria-hidden className="awning absolute inset-x-0 top-0 -z-10 h-[86%] [--stripe:72px]" />
      <div className="glass max-w-xl rounded-lg p-9">
      <p className="max-w-md text-4xl text-balance leading-snug font-extrabold">{title}</p>
      <figure className="mt-8 overflow-hidden rounded-md bg-sheet">
        <figcaption className="border-b border-line px-5 py-3 text-ink-2">{language === "bn" ? "নমুনা: করিম সাহেবের বাকি" : "Example: Mr Karim's Baki"}</figcaption>
        <ul className="khata-rule text-lg [--rule-x:3.25rem]">
          {rows.map((row, index) => (
            <li key={row.label} className="flex items-baseline border-b border-line py-3 pr-5 pl-20 last:border-0">
              <span className="flex-1">{row.label}</span>
              <span className={`num w-24 text-right ${row.amount.startsWith("-") ? "text-green" : ""}`}>{money(row.amount)}</span>
              <span className={`num w-28 text-right font-semibold ${index === rows.length - 1 ? "text-khata" : ""}`}>{money(row.balance)}</span>
            </li>
          ))}
        </ul>
      </figure>
      </div>
    </aside>
  );
}
