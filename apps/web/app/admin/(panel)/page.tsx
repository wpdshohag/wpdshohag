"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CareList } from "@/components/admin/care";
import { Events } from "@/components/admin/events";
import { Health } from "@/components/admin/health";
import { ChartTable, Columns } from "@/components/columns";
import { Choice, Loading, LoadError } from "@/components/ui";
import { useWords, type AdminEvent, type AdminShop, type PlanName } from "@/lib/admin";
import { api, type Page } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { fromPaisa, isZero, paisa } from "@/lib/money";
import type { StringKey } from "@/lib/strings";

type Overview = {
  work: { payments: number; payments_amount: string; payments_since: string | null; tickets: number; tickets_since: string | null };
  shops: number; used_today: number; used_this_week: number; sms_this_month: number;
  standing: Record<"paying" | "gifted" | "trial" | "grace" | "free" | "blocked", number>;
  types: { type: string; shops: number }[];
  trials: { days: number; ended: number; bought: number };
  income: { this_month: string; last_month_so_far: string; monthly_value: string; months: { month: string; amount: string; bills: number }[]; plans: (PlanName & { monthly_price: string; shops: number; value: string })[] };
  growth: { days: number; new: number; new_before: number; counted_since: string | null; daily: { date: string; new: number; used: number | null }[] };
};
const CARE_SHOWN = 6;
const SHOPS_SHOWN = 6;
const EVENTS_SHOWN = 6;

export default function AdminOverview() {
  const { w, longDay } = useWords();
  const [days, setDays] = useState<"30" | "90">("30");
  const view = useQuery({ queryKey: ["admin", "overview", days], placeholderData: (previous) => previous, queryFn: () => api<{ data: Overview }>("GET", `admin/overview?days=${days}`).then((r) => r.data) });
  const care = useQuery({ queryKey: ["admin", "shops", "care"], queryFn: () => api<Page<AdminShop>>("GET", "admin/shops?filter=care") });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <><div className="h-24" /><Loading /></>;
  const data = view.data;

  return (
    <>
      <header className="px-4 pt-5 pb-5 lg:px-8 lg:pt-7">
        <h1 className="text-2xl font-bold">{w("সারসংক্ষেপ", "Overview")}</h1>
        <p className="text-ink-2">{longDay(dhakaDate())}</p>
      </header>
      <div className="grid border-y border-line bg-sheet xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Income income={data.income} paying={data.standing.paying} />
        <Work data={data} care={care.data?.meta.total} />
      </div>
      <Care list={care} />
      <Growth data={data} days={days} setDays={setDays} />
      <div className="grid gap-x-12 gap-y-9 px-4 pt-9 lg:px-8 xl:grid-cols-2">
        <Newest />
        <Plans income={data.income} types={data.types} shops={data.shops} />
        <Section title={w("সিস্টেমের অবস্থা", "System")}><Health smsThisMonth={data.sms_this_month} /></Section>
        <Activity />
      </div>
    </>
  );
}

function Income({ income, paying }: { income: Overview["income"]; paying: number }) {
  const { w, money, count, month, day, t } = useWords();
  const difference = paisa(income.this_month) - paisa(income.last_month_so_far);
  const size = money(fromPaisa(difference < 0n ? -difference : difference));
  const compared = isZero(income.last_month_so_far) ? w("গত মাসের এই সময়ে কোনো টাকা আসেনি", "Nothing had come in by this day last month")
    : difference === 0n ? w("গত মাসের এই সময়ের সমান", "The same as by this day last month")
      : difference > 0n ? w(`গত মাসের এই সময়ের চেয়ে ${size} বেশি`, `${size} more than by this day last month`) : w(`গত মাসের এই সময়ের চেয়ে ${size} কম`, `${size} less than by this day last month`);
  // The short name of the month, as it stands after the day in a date.
  const name = (value: string) => day(`${value}-15`).split(" ").at(-1)!;
  const empty = income.months.every((row) => row.bills === 0);
  return (
    <section className="min-w-0 px-4 py-6 lg:px-8">
      <div className="mb-6 flex flex-wrap justify-between gap-x-12 gap-y-4">
        <div>
          <h2 className="text-ink-2">{w("এ মাসে এসেছে", "Received this month")}</h2>
          <p className="num text-5xl leading-tight font-extrabold">{money(income.this_month)}</p>
          <p className={clsx("num whitespace-normal", difference > 0n ? "text-green" : "text-ink-2")}>{compared}</p>
        </div>
        <div className="sm:text-right">
          <p className="text-ink-2">{w("চালু প্ল্যান থেকে মাসে", "A month from running plans")}</p>
          <p className="num text-2xl leading-snug font-bold">{money(income.monthly_value)}</p>
          <p className="text-ink-2">{w(`${count(paying)}টি দোকান টাকা দিয়ে চালাচ্ছে`, `${paying} paying shops`)}</p>
        </div>
      </div>
      {empty ? <p className="border-t border-line pt-4 text-ink-2">{w("এখনো কোনো টাকা আসেনি। প্রথম পেমেন্ট মিলিয়ে নিলে এখানে মাসে মাসে আয় দেখা যাবে।", "No money received yet. Once the first payment is confirmed, income by month shows here.")}</p> : (
        <Columns ticks={12} title={<span className="font-semibold">{w("১২ মাসের আয়", "Income in 12 months")}</span>}
          points={income.months.map((row) => ({ key: row.month, label: name(row.month), value: Number(row.amount), text: money(row.amount) }))}
          reading={(i) => <>{month(income.months[i].month)}: <strong className="font-semibold text-ink">{money(income.months[i].amount)}</strong>, {w(`${count(income.months[i].bills)}টি বিল`, `${income.months[i].bills} bills`)}</>}>
          <ChartTable label={t("home.table")} head={[w("মাস", "Month"), w("বিল", "Bills"), w("টাকা", "Amount")]} rows={income.months.map((row) => ({ key: row.month, cells: [month(row.month), count(row.bills), money(row.amount)] }))} />
        </Columns>
      )}
    </section>
  );
}

/** What waits for us today. Every line leads to the place where it is done. */
function Work({ data, care }: { data: Overview; care: number | undefined }) {
  const { w, count, money, day } = useWords();
  const { work } = data;
  const rows = [
    { href: "/admin/payments", amount: work.payments, label: w("পেমেন্ট মিলিয়ে দেখা", "Payments to check"), note: work.payments_since && w(`${money(work.payments_amount)}, ${day(work.payments_since)} থেকে অপেক্ষায়`, `${money(work.payments_amount)}, waiting since ${day(work.payments_since)}`) },
    { href: "/admin/tickets", amount: work.tickets, label: w("প্রশ্নের উত্তর দেওয়া", "Questions to answer"), note: work.tickets_since && w(`${day(work.tickets_since)} থেকে অপেক্ষায়`, `Waiting since ${day(work.tickets_since)}`) },
    { href: "/admin/shops?filter=care", amount: care, label: w("দোকানের খোঁজ নেওয়া", "Shops to talk to"), note: null },
  ];
  return (
    <section className="flex flex-col border-line max-xl:-order-1 max-xl:border-b xl:border-l">
      <h2 className="px-4 pt-6 pb-3 text-lg font-semibold lg:px-8 xl:px-6">{w("আজকের কাজ", "To do today")}</h2>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map(({ href, amount, label, note }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-18 items-center gap-4 px-4 py-3 hover:bg-sunk lg:px-8 xl:px-6">
              <span className={clsx("num min-w-9 text-3xl font-bold", amount ? "text-ink" : "text-ink-3")}>{amount === undefined ? "–" : count(amount)}</span>
              <span className="min-w-0 flex-1"><span className={clsx("block", amount ? "font-medium" : "text-ink-2")}>{label}</span>{!!amount && note && <span className="block text-sm text-ink-2">{note}</span>}</span>
              <ChevronRight size={18} aria-hidden className="shrink-0 text-ink-3" />
            </Link>
          </li>
        ))}
      </ul>
      <dl className="mt-auto flex justify-between gap-4 border-t border-line px-4 py-4 lg:px-8 xl:px-6 [&_dd]:text-xl [&_dd]:font-bold [&_dt]:text-sm [&_dt]:text-ink-2">
        <div><dt>{w("আজ খুলেছে", "Opened today")}</dt><dd className="num">{count(data.used_today)}</dd></div>
        <div><dt>{w("৭ দিনে খুলেছে", "In 7 days")}</dt><dd className="num">{count(data.used_this_week)}</dd></div>
        <div><dt>{w("মোট দোকান", "All shops")}</dt><dd className="num">{count(data.shops)}</dd></div>
      </dl>
    </section>
  );
}

function Care({ list }: { list: { data?: Page<AdminShop>; error: unknown; refetch: () => unknown } }) {
  const { w, count } = useWords();
  const total = list.data?.meta.total ?? 0;
  return (
    <section className="pt-9">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 px-4 pb-3 lg:px-8">
        <h2 className="text-lg font-semibold">{w("যাদের সাথে কথা বলা দরকার", "Shops to talk to")}</h2>
        {total > CARE_SHOWN && <Link href="/admin/shops?filter=care" className="text-brand-ink underline underline-offset-4">{w(`সব ${count(total)}টি দেখুন`, `See all ${total}`)}</Link>}
      </div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading rows={3} /> : total === 0
        ? <p className="border-y border-line bg-sheet px-4 py-5 text-ink-2 lg:px-8">{w("এখন কাউকে ফোন করার দরকার নেই। কারও মেয়াদ ফুরিয়ে এলে বা কেউ ৭ দিন না ঢুকলে এখানে আসবে।", "Nobody needs a call now. A shop shows here when its time is nearly over, or when it was not opened for 7 days.")}</p>
        : <CareList shops={list.data.data.slice(0, CARE_SHOWN)} />}
    </section>
  );
}

function Growth({ data, days, setDays }: { data: Overview; days: "30" | "90"; setDays: (days: "30" | "90") => void }) {
  const { w, count, day, t } = useWords();
  const { growth, standing, trials } = data;
  const counted = growth.daily.flatMap((row) => (row.used === null ? [] : [{ date: row.date, used: row.used }]));
  const shops = (value: number) => w(`${count(value)}টি দোকান`, `${value} shops`);
  const places = [
    [w("টাকা দিয়ে চালাচ্ছে", "Paying"), standing.paying], [w("ফ্রি ট্রায়ালে", "On free trial"), standing.trial], [w("আমাদের দেওয়া ফ্রি দিনে", "On days we gave"), standing.gifted],
    [w("মেয়াদ শেষ, ছাড়ের ৭ দিনে", "Ended, in the 7 extra days"), standing.grace], [w("ফ্রি প্ল্যানে", "On the free plan"), standing.free],
  ] as const;
  return (
    <section className="px-4 pt-9 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong pb-2">
        <h2 className="text-lg font-semibold">{w("দোকান", "Shops")} <span className="num ml-1">{count(data.shops)}</span></h2>
        <Choice hideLabel label={w("কত দিনের", "Days")} value={days} onChange={setDays} options={[{ value: "30", label: w("৩০ দিন", "30 days") }, { value: "90", label: w("৯০ দিন", "90 days") }]} />
      </div>
      <div className="grid gap-x-12 gap-y-9 pt-5 md:grid-cols-2 xl:grid-cols-3">
        <Columns whole short ticks={4} title={<span className="font-semibold">{w("নতুন দোকান", "New shops")} <span className="font-normal text-ink-2">{w(`${count(growth.new)}টি, আগের ${count(growth.days)} দিনে ${count(growth.new_before)}টি`, `${growth.new}, ${growth.new_before} in the ${growth.days} days before`)}</span></span>}
          points={growth.daily.map((row) => ({ key: row.date, label: day(row.date), value: row.new, text: shops(row.new) }))} reading={(i) => <>{day(growth.daily[i].date)}: <strong className="font-semibold text-ink">{count(growth.daily[i].new)}</strong></>} />
        <div>
          {counted.length > 1 ? (
            <Columns whole short ticks={4} title={<span className="font-semibold">{w("দিনে কতটি দোকান ব্যবহার করেছে", "Shops in use each day")}</span>}
              points={counted.map((row) => ({ key: row.date, label: day(row.date), value: row.used, text: shops(row.used) }))} reading={(i) => <>{day(counted[i].date)}: <strong className="font-semibold text-ink">{count(counted[i].used)}</strong></>} />
          ) : (
            <><h3 className="font-semibold">{w("দিনে কতটি দোকান ব্যবহার করেছে", "Shops in use each day")}</h3><p className="mt-2 text-ink-2">{w("গোনা আজ শুরু হয়েছে। কাল থেকে এখানে প্রতিদিনের ছবি দেখা যাবে।", "Counting started today. From tomorrow each day shows here.")}</p></>
          )}
        </div>
        <div className="max-xl:md:col-span-2">
          <h3 className="mb-2 font-semibold">{w("এখন কে কোথায়", "Where shops stand now")}</h3>
          <Bars rows={places.map(([label, value]) => ({ key: label, label, value, text: count(value) }))} />
          {standing.blocked > 0 && <p className="mt-2 text-sm text-ink-2">{w(`এর মধ্যে ${count(standing.blocked)}টি দোকান আমরা বন্ধ রেখেছি।`, `We have blocked ${standing.blocked} of these.`)}</p>}
          {trials.ended > 0 && <p className="mt-3 border-t border-line pt-2.5 text-ink-2">{w(`গত ${count(trials.days)} দিনে ${count(trials.ended)}টি ট্রায়াল শেষ হয়েছে, তার ${count(trials.bought)}টি দোকান প্ল্যান কিনেছে।`, `${trials.ended} trials ended in the last ${trials.days} days, and ${trials.bought} of those shops bought a plan.`)}</p>}
        </div>
      </div>
      <ChartTable label={t("home.table")} head={[t("common.date"), w("নতুন", "New"), w("ব্যবহার করেছে", "In use")]} rows={growth.daily.map((row) => ({ key: row.date, cells: [day(row.date), count(row.new), row.used === null ? "–" : count(row.used)] }))} />
    </section>
  );
}

function Newest() {
  const { w, t, day } = useWords();
  const list = useQuery({ queryKey: ["admin", "shops", "newest"], queryFn: () => api<Page<AdminShop>>("GET", "admin/shops") });
  return (
    <Section title={w("নতুন এসেছে", "Newest shops")} link={["/admin/shops", w("সব দোকান", "All shops")]}>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading rows={4} /> : list.data.data.length === 0 ? <p className="py-3 text-ink-2">{w("এখনো কোনো দোকান নেই।", "No shops yet.")}</p> : (
        <ul className="divide-y divide-line">
          {list.data.data.slice(0, SHOPS_SHOWN).map((shop) => (
            <li key={shop.id}>
              <Link href={`/admin/shops?id=${shop.id}`} className="flex items-baseline justify-between gap-4 py-2.5 hover:text-brand-ink">
                <span className="min-w-0"><span className="block truncate font-medium">{shop.name}</span><span className="block truncate text-sm text-ink-2">{[shop.owner?.name, t(`type.${shop.business_type}` as StringKey)].filter(Boolean).join(", ")}</span></span>
                <span className="num text-sm text-ink-2">{day(shop.created_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Plans({ income, types, shops }: { income: Overview["income"]; types: Overview["types"]; shops: number }) {
  const { w, t, money, count, planName } = useWords();
  return (
    <Section title={w("কোন প্ল্যান কত আনে", "What each plan brings")} link={["/admin/settings", w("দাম বদলান", "Change prices")]}>
      <table className="w-full">
        <thead className="text-left text-sm text-ink-2"><tr><th className="py-1.5 font-medium">{w("প্ল্যান", "Plan")}</th><th className="text-right font-medium">{w("দাম", "Price")}</th><th className="text-right font-medium">{w("দোকান", "Shops")}</th><th className="text-right font-medium">{w("মাসে", "A month")}</th></tr></thead>
        <tbody>{income.plans.map((plan) => <tr key={plan.id} className="border-t border-line"><td className="py-2">{planName(plan)}</td><td className="num text-right text-ink-2">{money(plan.monthly_price)}</td><td className="num text-right">{count(plan.shops)}</td><td className="num text-right font-medium">{money(plan.value)}</td></tr>)}</tbody>
      </table>
      {shops > 0 && <div className="pt-4"><h3 className="mb-2 font-semibold">{w("কোন ধরনের দোকান", "Kinds of shop")}</h3><Bars rows={types.map((row) => ({ key: row.type, label: t(`type.${row.type}` as StringKey), value: row.shops, text: count(row.shops) }))} /></div>}
    </Section>
  );
}

function Activity() {
  const { w } = useWords();
  const events = useQuery({ queryKey: ["admin", "events", 1], queryFn: () => api<Page<AdminEvent>>("GET", "admin/events") });
  // Signing in is on the full page. Here it would push out what matters.
  const done = events.data?.data.filter((event) => event.action !== "admin.signed_in").slice(0, EVENTS_SHOWN);
  return (
    <Section title={w("আমরা যা করেছি", "What we did")} link={["/admin/activity", w("সব দেখুন", "See all")]}>
      {events.error ? <LoadError error={events.error} retry={() => events.refetch()} /> : !done ? <Loading rows={4} /> : done.length === 0 ? <p className="py-3 text-ink-2">{w("এখনো কিছু করা হয়নি।", "Nothing yet.")}</p> : <Events events={done} />}
    </Section>
  );
}

function Section({ title, link, children }: { title: string; link?: [string, string]; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="flex items-baseline justify-between gap-4 border-b border-line-strong pb-1.5"><h2 className="text-lg font-semibold">{title}</h2>{link && <Link href={link[0]} className="text-brand-ink underline underline-offset-4">{link[1]}</Link>}</div>
      {children}
    </section>
  );
}

/** Parts of a whole, each with its number written out. */
function Bars({ rows }: { rows: { key: string; label: string; value: number; text: string }[] }) {
  const top = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key}>
          <span className="flex justify-between gap-4"><span className={row.value ? undefined : "text-ink-2"}>{row.label}</span><span className="num font-medium">{row.text}</span></span>
          <span aria-hidden className="mt-1 block h-1.5 bg-sunk"><span className="block h-full rounded-r-[3px] bg-brand" style={{ width: `${(row.value / top) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
