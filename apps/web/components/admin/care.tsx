"use client";

import clsx from "clsx";
import { MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Tag } from "@/components/ui";
import { useWords, type AdminShop } from "@/lib/admin";

type Care = NonNullable<AdminShop["care"]>;
const tones = { grace: "khata", plan_ending: "amber", trial_ending: "amber", quiet: "neutral" } as const;

/** Shops that need a talk: why, and the owner one tap away. */
export function CareList({ shops, pick }: { shops: AdminShop[]; pick?: (shop: AdminShop) => ReactNode }) {
  const { w, day, planName } = useWords();
  const why = ({ reason, date }: Care) => ({
    grace: w(`${day(date)} মেয়াদ শেষ`, `Ended ${day(date)}`), plan_ending: w(`${day(date)} মেয়াদ শেষ হবে`, `Ends ${day(date)}`),
    trial_ending: w(`${day(date)} ট্রায়াল শেষ হবে`, `Trial ends ${day(date)}`), quiet: w(`${day(date)}-এর পর আর ঢোকেনি`, `Not opened since ${day(date)}`),
  })[reason];
  return (
    <ul className="divide-y divide-line border-y border-line bg-sheet">
      {shops.map((shop) => shop.care && (
        <li key={shop.id} className="flex items-center gap-x-4 px-4 py-2 hover:bg-sunk lg:px-8">
          {pick?.(shop)}
          <Link href={`/admin/shops?id=${shop.id}`} className="grid min-w-0 flex-1 gap-x-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_7rem]">
            <span className="min-w-0"><span className="block truncate font-semibold">{shop.name}</span><span className="block truncate text-sm text-ink-2">{shop.owner?.name}</span></span>
            <span><Tag tone={tones[shop.care.reason]}>{why(shop.care)}</Tag></span>
            <span className="text-sm text-ink-2 max-lg:hidden">{planName(shop.plan)}</span>
          </Link>
          {shop.owner && <Contact shop={shop} />}
        </li>
      ))}
    </ul>
  );
}

/** Phone and WhatsApp. The message is only written; a person reads it and presses send. */
export function Contact({ shop, wide }: { shop: Pick<AdminShop, "name" | "owner" | "care">; wide?: boolean }) {
  const { w, language, day } = useWords();
  if (!shop.owner) return null;
  const { name, phone } = shop.owner;
  const date = shop.care ? day(shop.care.date) : "";
  const hello = w(`আসসালামু আলাইকুম ${name}, Khatapati থেকে বলছি।`, `Hello ${name}, this is Khatapati.`);
  const text = shop.care ? {
    grace: w(`${shop.name}-এর প্ল্যানের মেয়াদ ${date} শেষ হয়েছে। হিসাব আগের মতোই আছে। চালিয়ে যেতে অ্যাপের "প্ল্যান ও বিল" থেকে মেয়াদ বাড়াতে পারেন।`, `The plan of ${shop.name} ended on ${date}. Your records are safe. You can renew under "Plan & billing" in the app.`),
    plan_ending: w(`${shop.name}-এর প্ল্যানের মেয়াদ ${date} শেষ হবে। আগেই বাড়িয়ে নিলে বাকি দিনগুলো হারাবে না।`, `The plan of ${shop.name} ends on ${date}. If you renew early you keep the days that are left.`),
    trial_ending: w(`${shop.name}-এর ফ্রি ট্রায়াল ${date} শেষ হবে। কেমন লাগছে? কোথাও আটকালে জানান, দেখিয়ে দেব।`, `The free trial of ${shop.name} ends on ${date}. How is it going? Tell us if anything is unclear.`),
    quiet: w(`${shop.name}-এর হিসাব কয়েক দিন ধরে লেখা হয়নি। কোথাও অসুবিধা হচ্ছে কি? জানালে সাহায্য করব।`, `${shop.name} has not been opened for some days. Is something in the way? We are glad to help.`),
  }[shop.care.reason] : "";
  const look = clsx("inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-line-strong bg-sheet font-medium hover:bg-brand-soft", wide && "px-4");
  return (
    <span className="flex shrink-0 gap-2" lang={language}>
      <a className={look} href={`tel:${phone}`} aria-label={w(`${name}-কে ফোন করুন`, `Call ${name}`)} title={phone}><Phone size={18} strokeWidth={1.9} aria-hidden />{wide && w("ফোন", "Call")}</a>
      <a className={look} href={`https://wa.me/88${phone}?text=${encodeURIComponent(`${hello} ${text}`.trim())}`} target="_blank" rel="noreferrer" aria-label={w(`${name}-কে WhatsApp করুন`, `WhatsApp ${name}`)} title="WhatsApp"><MessageCircle size={18} strokeWidth={1.9} aria-hidden />{wide && "WhatsApp"}</a>
    </span>
  );
}
