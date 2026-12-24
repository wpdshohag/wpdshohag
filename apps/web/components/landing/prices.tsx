"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api";
import { buttonClass } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { fill, type Copy } from "./copy";

type Plan = { id: string; name_bn: string; name_en: string; monthly_price: string; max_products: number | null; max_staff: number | null; max_branches: number | null; monthly_sms: number; monthly_questions: number; features: string[] };
type Offers = { plans: Plan[]; trial_days: number; support_phone: string | null; support_email: string | null; assistant: boolean };

/** Staff change prices and limits in the platform panel, so this page always asks for them and never keeps its own. */
export const useOffers = () => useQuery({ queryKey: ["offers"], staleTime: 300_000, queryFn: () => api<{ data: Offers }>("GET", "plans").then((r) => r.data) });

export function Prices({ c, start, href }: { c: Copy["price"]; start: string; href: string }) {
  const { money, count, language } = useI18n();
  const offers = useOffers();
  if (offers.error) return <div className="border-y border-line-strong py-10"><p className="mb-4">{c.failed}</p><button type="button" className={buttonClass()} onClick={() => offers.refetch()}>{c.retry}</button></div>;
  if (!offers.data) return <div aria-busy="true" className="h-96 border-y border-line-strong py-10 text-ink-2">{c.loading}</div>;
  const { plans, trial_days: days, assistant } = offers.data;
  const amount = (value: number | null) => (value === null ? c.unlimited : count(value));
  const rows: [string, (plan: Plan) => string][] = [
    [c.products, (p) => amount(p.max_products)], [c.staff, (p) => amount(p.max_staff)], [c.branches, (p) => amount(p.max_branches)], [c.sms, (p) => count(p.monthly_sms)],
    ...(assistant ? [[c.questions, (p: Plan) => count(p.monthly_questions)] as [string, (plan: Plan) => string]] : []),
  ];
  return (
    <>
      {days > 0 && <p className="lead mb-10">{fill(c.lead, { days: count(days) })}</p>}
      <ul className="grid border-t-2 border-ink sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan, index) => (
          <li key={plan.id} className={clsx("flex flex-col border-line py-6 max-sm:border-b sm:px-6 lg:first:pl-0", index % 2 === 1 && "sm:border-l", index === 2 && "lg:border-l", index > 1 && "sm:max-lg:border-t")}>
            <h3 className="text-xl font-semibold">{language === "bn" ? plan.name_bn : plan.name_en}</h3>
            <p className="mt-1 mb-4"><span className="num text-5xl font-extrabold">{money(plan.monthly_price)}</span>{!isZero(plan.monthly_price) && <span className="text-ink-2"> {c.month}</span>}</p>
            <dl className="max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-6">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3 border-t border-line py-2"><dt className="text-ink-2">{label}</dt><dd className="num font-medium">{value(plan)}</dd></div>)}</dl>
            <p className="border-t border-line pt-2 text-brand-ink empty:hidden sm:min-h-6">{plan.features.includes("auto_reminders") && c.reminders}</p>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-5 border-t border-line-strong pt-6"><p className="max-w-xl text-lg">{c.every}</p><Link href={href} className={buttonClass("primary", "min-h-13 px-7 text-lg font-semibold")}>{start}</Link></div>
    </>
  );
}
