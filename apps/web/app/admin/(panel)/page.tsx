"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Loading, LoadError, PageHead } from "@/components/ui";
import { actionName, eventDetails, useWords, type AdminEvent, type PlanName } from "@/lib/admin";
import { api, type Page } from "@/lib/api";

type Overview = {
  shops: number; new_this_month: number; used_this_week: number; on_trial: number; paying: number; monthly_value: string; by_plan: (PlanName & { shops: number })[];
  received: { month: string; amount: string; bills: number }[]; payments_waiting: number; tickets_open: number; sms_this_month: number;
};
type Health = {
  environment: string; php: string; database: { version: string; size: number }; disk_free: number | null; daily_run_at: string | null; daily_run_ok: boolean;
  sms: { connected: boolean; driver: string; last_day: number; failed: number }; gateways: string[]; codes: string;
};
const get = <T,>(path: string) => () => api<{ data: T }>("GET", `admin/${path}`).then((r) => r.data);

export default function AdminOverview() {
  const { w, money, count, month, day, time, planName, language } = useWords();
  const view = useQuery({ queryKey: ["admin", "overview"], queryFn: get<Overview>("overview") });
  const health = useQuery({ queryKey: ["admin", "health"], queryFn: get<Health>("health") });
  const events = useQuery({ queryKey: ["admin", "events"], queryFn: () => api<Page<AdminEvent>>("GET", "admin/events").then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <><div className="h-20" /><Loading /></>;
  const data = view.data;
  const size = (bytes: number) => `${count((bytes / 1024 ** 3).toFixed(bytes < 1024 ** 3 ? 2 : 0))} GB`;

  return (
    <>
      <PageHead title={w("সারসংক্ষেপ", "Overview")} />
      {([["/admin/payments", data.payments_waiting, w("টি পেমেন্ট মিলিয়ে দেখা বাকি", " payments to check")], ["/admin/tickets", data.tickets_open, w("টি প্রশ্নের উত্তর বাকি", " questions to answer")]] as const).map(([href, amount, label]) => amount > 0 && (
        <Link key={href} href={href} className="flex min-h-12 items-center justify-between border-b border-line bg-amber-soft px-4 font-medium text-amber lg:px-8">{count(amount)}{label}<ChevronRight size={18} aria-hidden /></Link>
      ))}
      <div className="grid gap-x-12 gap-y-8 px-4 pt-6 md:grid-cols-2 lg:px-8">
        <Section title={w("দোকান", "Shops")}>
          <Line label={w("মোট দোকান", "All shops")} value={count(data.shops)} />
          <Line label={w("এ মাসে নতুন", "New this month")} value={count(data.new_this_month)} />
          <Line label={w("গত ৭ দিনে ব্যবহার করেছে", "Used in the last 7 days")} value={count(data.used_this_week)} />
          <Line label={w("ট্রায়ালে", "On trial")} value={count(data.on_trial)} />
          <Line label={w("টাকা দিয়ে চালাচ্ছে", "Paying")} value={count(data.paying)} strong />
          {data.by_plan.map((plan) => <Line key={plan.id} label={planName(plan)} value={count(plan.shops)} quiet />)}
        </Section>
        <Section title={w("আয়", "Income")}>
          <Line label={w("চালু প্ল্যান থেকে মাসে", "A month from running plans")} value={money(data.monthly_value)} strong />
          {data.received.length === 0 && <p className="py-3 text-ink-2">{w("এখনো কোনো টাকা আসেনি।", "No money received yet.")}</p>}
          {[...data.received].reverse().map((row) => <Line key={row.month} label={`${month(row.month)}, ${w(`${count(row.bills)}টি বিল`, `${row.bills} bills`)}`} value={money(row.amount)} />)}
        </Section>
        <Section title={w("সিস্টেমের অবস্থা", "System")}>
          {health.error ? <LoadError error={health.error} retry={() => health.refetch()} /> : !health.data ? <Loading rows={4} /> : (
            <>
              <Line label={w("সকালের কাজ", "Morning round")} bad={!health.data.daily_run_ok} value={health.data.daily_run_at ? `${day(health.data.daily_run_at)}, ${time(health.data.daily_run_at)}` : w("কখনো চলেনি, cron লাগবে", "Never ran, needs cron")} />
              <Line label="SMS" bad={!health.data.sms.connected || health.data.sms.failed > 0} value={health.data.sms.connected ? w(`${count(health.data.sms.last_day)}টি, সমস্যা ${count(health.data.sms.failed)}টি (২৪ ঘণ্টা)`, `${health.data.sms.last_day} sent, ${health.data.sms.failed} problems (24 h)`) : w("যুক্ত নয়", "Not connected")} />
              <Line label={w("এ মাসের SMS", "SMS this month")} value={count(data.sms_this_month)} />
              <Line label={w("টাকা নেওয়ার পথ", "Ways to pay")} bad={health.data.gateways.length === 0} value={health.data.gateways.join(", ") || w("একটিও চালু নেই", "None open")} />
              <Line label={w("সাইন আপের কোড যায়", "Sign-up codes go by")} bad={health.data.codes !== "sms"} value={health.data.codes} />
              <Line label={w("ডেটাবেস", "Database")} value={`${health.data.database.version.split(" ")[0]}, ${size(health.data.database.size)}`} />
              {health.data.disk_free !== null && <Line label={w("সার্ভারে খালি জায়গা", "Free disk space")} bad={health.data.disk_free < 2 * 1024 ** 3} value={size(health.data.disk_free)} />}
              <Line label={w("পরিবেশ", "Environment")} value={`${health.data.environment}, PHP ${health.data.php}`} />
            </>
          )}
        </Section>
        <Section title={w("পরিচালকদের কাজ", "What staff did")}>
          {events.data?.slice(0, 12).map((event) => (
            <div key={event.id} className="py-2">
              <p><span className="font-medium">{actionName(event.action, language === "bn")}</span>{event.shop && <>, <Link className="text-green underline underline-offset-2" href={`/admin/shops?id=${event.shop.id}`}>{event.shop.name}</Link></>}</p>
              <p className="num text-sm break-words whitespace-normal text-ink-2">{[event.admin, `${day(event.created_at)}, ${time(event.created_at)}`, eventDetails(event.data)].filter(Boolean).join(", ")}</p>
            </div>
          ))}
        </Section>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0"><h2 className="border-b border-line-strong pb-1 text-lg font-semibold">{title}</h2><div className="divide-y divide-line">{children}</div></section>;
}
function Line({ label, value, strong, quiet, bad }: { label: string; value: string; strong?: boolean; quiet?: boolean; bad?: boolean }) {
  return <p className={clsx("flex items-baseline justify-between gap-4 py-2", quiet && "pl-4 text-ink-2")}><span>{label}</span><span className={clsx("num text-right", strong ? "text-xl font-bold" : "font-medium", bad && "text-khata")}>{value}</span></p>;
}
