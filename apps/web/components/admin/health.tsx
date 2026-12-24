"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Loading, LoadError } from "@/components/ui";
import { useWords } from "@/lib/admin";
import { api } from "@/lib/api";

type Report = {
  environment: string; php: string; database: { version: string; size: number }; disk_free: number | null; daily_run_at: string | null; daily_run_ok: boolean;
  sms: { connected: boolean; last_day: number; failed: number }; gateways: string[]; codes: string;
};
const GB = 1024 ** 3;

/** What is broken comes first and says what to do about it. What works stays short. */
export function Health({ smsThisMonth }: { smsThisMonth: number }) {
  const { w, count, day, time } = useWords();
  const health = useQuery({ queryKey: ["admin", "health"], queryFn: () => api<{ data: Report }>("GET", "admin/health").then((r) => r.data) });
  if (health.error) return <LoadError error={health.error} retry={() => health.refetch()} />;
  if (!health.data) return <Loading rows={4} />;
  const { sms, database, ...now } = health.data;
  const size = (bytes: number) => (bytes < GB ? `${count(Math.max(1, Math.round(bytes / 1024 ** 2)))} MB` : `${count(Math.round(bytes / GB))} GB`);
  const settings = <Link href="/admin/settings" className="font-medium text-brand-ink underline underline-offset-2">{w("সেটিংস", "Settings")}</Link>;
  const ways: Record<string, string> = { transfer: w("bKash/Nagad-এ পাঠানো", "bKash/Nagad transfer"), sslcommerz: "SSLCommerz" };

  const lines: { name: string; bad: boolean; value: string; fix?: ReactNode }[] = [
    { name: w("প্রতিদিন সকালের কাজ", "Morning round"), bad: !now.daily_run_ok, value: now.daily_run_at ? `${day(now.daily_run_at)}, ${time(now.daily_run_at)}` : w("কখনো চলেনি", "Never ran"), fix: w("তাগাদা, মেয়াদের খবর আর দিনের হিসাব যাচ্ছে না। হোস্টিংয়ের Cron Jobs-এ কাজটি যোগ করতে হবে।", "Reminders, plan notices and daily summaries are not going out. Add the job under Cron Jobs at the host.") },
    { name: w("SMS পাঠানো", "Sending SMS"), bad: !sms.connected || sms.failed > 0, value: sms.connected ? w(`২৪ ঘণ্টায় ${count(sms.last_day)}টি, এ মাসে ${count(smsThisMonth)}টি`, `${sms.last_day} in 24 hours, ${smsThisMonth} this month`) : w("যুক্ত নয়", "Not connected"), fix: sms.connected ? <>{w(`${count(sms.failed)}টি পৌঁছায়নি বা নিশ্চিত নয়। ব্যালেন্স দেখুন: `, `${sms.failed} failed or unclear. Check the balance: `)}{settings}</> : <>{w("SMS অ্যাকাউন্ট যোগ করুন: ", "Add the SMS account: ")}{settings}</> },
    { name: w("সাইন আপের কোড", "Sign-up codes"), bad: now.codes !== "sms", value: now.codes === "sms" ? w("SMS-এ যায়", "By SMS") : now.codes === "screen" ? w("স্ক্রিনে দেখায়", "Shown on the screen") : now.codes, fix: <>{w("কোড মোবাইলে যাচ্ছে না, তাই নম্বর যাচাই হচ্ছে না। SMS অ্যাকাউন্ট যোগ করুন: ", "Codes do not go to the phone, so numbers are not verified. Add the SMS account: ")}{settings}</> },
    { name: w("টাকা নেওয়ার পথ", "Ways to be paid"), bad: now.gateways.length === 0, value: now.gateways.map((way) => ways[way] ?? way).join(", ") || w("একটিও চালু নেই", "None open"), fix: <>{w("দোকান প্ল্যান কিনতে পারছে না। bKash বা Nagad নম্বর দিন: ", "Shops cannot buy a plan. Add a bKash or Nagad number: ")}{settings}</> },
    ...(now.disk_free === null ? [] : [{ name: w("সার্ভারে খালি জায়গা", "Free space on the server"), bad: now.disk_free < 2 * GB, value: size(now.disk_free), fix: w("জায়গা ফুরালে বিক্রি সেভ হবে না। পুরোনো ফাইল সরান বা হোস্টিং বাড়ান।", "When it runs out, sales cannot be saved. Remove old files or get more space.") }]),
  ];
  return (
    <>
      <ul className="divide-y divide-line">
        {[...lines].sort((a, b) => Number(b.bad) - Number(a.bad)).map((line) => (
          <li key={line.name} className="flex gap-3 py-2.5">
            {line.bad ? <TriangleAlert size={18} aria-label={w("সমস্যা", "Problem")} className="mt-1 shrink-0 text-khata" /> : <Check size={18} aria-label={w("ঠিক আছে", "Fine")} className="mt-1 shrink-0 text-green" />}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap justify-between gap-x-4"><span>{line.name}</span><span className={line.bad ? "font-medium text-khata" : "text-ink-2"}>{line.value}</span></p>
              {line.bad && <p className="mt-0.5 text-sm text-ink-2">{line.fix}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="border-t border-line pt-2.5 text-sm text-ink-3">{w("ডেটাবেস", "Database")} {size(database.size)}, PostgreSQL {database.version.split(" ")[0]}, PHP {now.php}, {now.environment}</p>
    </>
  );
}
