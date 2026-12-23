"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useState } from "react";
import { CareList, Contact } from "@/components/admin/care";
import { Events } from "@/components/admin/events";
import { useToast } from "@/components/providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, ReasonDialog, SearchBox, SelectField, Tag, TextField } from "@/components/ui";
import { useWords, type AdminEvent, type AdminShop, type PlanName } from "@/lib/admin";
import { api, type Page } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { parseNumber } from "@/lib/money";
import { useSave } from "@/lib/session";
import type { StringKey } from "@/lib/strings";

type Detail = AdminShop & {
  address: string | null; phone: string | null; blocked_reason: string | null; days_used: string[]; counted_since: string | null; plans: PlanName[];
  invoices: { id: string; number: string; plan_id: string; months: number; amount: string; status: string; paid_at: string | null; created_at: string }[];
  tickets: { id: string; subject: string; status: "open" | "answered" | "closed"; last_message_at: string }[]; events: AdminEvent[];
};
const tones = { trial: "neutral", active: "green", grace: "amber", ended: "khata", free: "neutral" } as const;

export default function AdminShops() {
  return <Suspense><Shops /></Suspense>;
}

function Shops() {
  const params = useSearchParams();
  const id = params.get("id");
  const filter = params.get("filter") === "care" ? "care" : "";
  return id ? <ShopDetail key={id} id={id} /> : <ShopList key={filter} start={filter} />;
}

type Filter = "" | "care" | "trial" | "paid" | "ended" | "blocked";
function ShopList({ start }: { start: Filter }) {
  const { w, t, day, planName } = useWords();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>(start);
  const [page, setPage] = useState(1);
  const term = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["admin", "shops", term, filter, page], placeholderData: (previous) => previous, queryFn: () => api<Page<AdminShop>>("GET", `admin/shops?${new URLSearchParams({ page: String(page), ...(term && { search: term }), ...(filter && { filter }) })}`) });
  return (
    <>
      <PageHead title={w("দোকান", "Shops")} />
      <div className="flex flex-wrap gap-3 px-4 pb-4 lg:px-8">
        <SearchBox value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder={w("দোকান, মালিক বা মোবাইল", "Shop, owner or phone")} />
        <Choice hideLabel label={w("অবস্থা", "Status")} value={filter} onChange={(value) => { setFilter(value); setPage(1); }} options={[{ value: "", label: w("সব", "All") }, { value: "care", label: w("কথা বলা দরকার", "Need a talk") }, { value: "trial", label: w("ট্রায়াল", "Trial") }, { value: "paid", label: w("চালু প্ল্যান", "Paid") }, { value: "ended", label: w("মেয়াদ শেষ", "Ended") }, { value: "blocked", label: w("বন্ধ", "Blocked") }]} />
      </div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.data.length === 0 ? <Empty title={w("কোনো দোকান নেই", "No shops")} hint={filter === "care" && !term ? w("কারও মেয়াদ ফুরিয়ে আসছে না, আর সবাই নিয়মিত ঢুকছে।", "No plan is about to end and everyone comes in regularly.") : w("অন্য নাম বা মোবাইল দিয়ে খুঁজুন।", "Try another name or phone.")} /> : filter === "care" && list.data.data.every((shop) => shop.care) ? <CareList shops={list.data.data} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((shop) => (
            <li key={shop.id}>
              <Link href={`/admin/shops?id=${shop.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-sunk lg:px-8">
                <span className="min-w-52 flex-1"><span className="block font-semibold">{shop.name}</span><span className="num text-sm whitespace-normal text-ink-2">{[shop.owner?.name, shop.owner?.phone, t(`type.${shop.business_type}` as StringKey)].filter(Boolean).join(", ")}</span></span>
                <span className="text-sm text-ink-2">{shop.last_used_on ? w(`শেষ ব্যবহার ${day(shop.last_used_on)}`, `Last used ${day(shop.last_used_on)}`) : w("ব্যবহার করেনি", "Never used")}</span>
                {shop.is_blocked && <Tag tone="khata">{w("বন্ধ", "Blocked")}</Tag>}
                <Tag tone={tones[shop.plan.status]}>{planName(shop.plan)}{shop.plan.ends_at && `, ${day(shop.plan.ends_at)}`}</Tag>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pager {...list.data.meta} onChange={setPage} />}
    </>
  );
}

function ShopDetail({ id }: { id: string }) {
  const { w, t, money, day, fullDay, planName, count } = useWords();
  const router = useRouter();
  const toast = useToast();
  const [dialog, setDialog] = useState<"days" | "block" | null>(null);
  const view = useQuery({ queryKey: ["admin", "shop", id], queryFn: () => api<{ data: Detail }>("GET", `admin/shops/${id}`).then((r) => r.data) });
  const done = { onSuccess: () => { setDialog(null); toast(w("সেভ হয়েছে", "Saved")); } };
  const block = useSave((reason: string) => api("POST", `admin/shops/${id}/block`, { reason }), done);
  const unblock = useSave(() => api("POST", `admin/shops/${id}/unblock`), done);
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const shop = view.data;
  const billPlan = (id: string) => { const plan = shop.plans.find((p) => p.id === id); return plan ? planName(plan) : id; };
  const heading = "border-b border-line-strong pb-1 text-lg font-semibold";
  return (
    <>
      <PageHead title={shop.name}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => router.push("/admin/shops")}>{w("সব দোকান", "All shops")}</Button>
          {shop.is_blocked ? <Button busy={unblock.isPending} onClick={() => unblock.mutate()}>{w("আবার খুলে দিন", "Unblock")}</Button> : <Button className="text-khata" onClick={() => setDialog("block")}>{w("দোকান বন্ধ করুন", "Block shop")}</Button>}
          <Button look="primary" onClick={() => setDialog("days")}>{w("ফ্রি দিন দিন", "Give free days")}</Button>
        </div>
      </PageHead>
      {shop.is_blocked && <p className="mx-4 mb-4 rounded-md bg-khata-soft px-3 py-2 font-medium text-khata lg:mx-8">{w("বন্ধ", "Blocked")}: {shop.blocked_reason}</p>}
      <div className="px-4 lg:px-8"><ErrorNote error={unblock.error} /></div>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-x-10 gap-y-4 border-y border-line bg-sheet px-4 py-4 lg:px-8"><DaysUsed days={shop.days_used} since={shop.counted_since} joined={shop.created_at} /><Contact shop={shop} wide /></div>
      <div className="grid gap-x-12 gap-y-8 px-4 md:grid-cols-2 lg:px-8">
        <section>
          <h2 className={heading}>{w("পরিচয়", "About")}</h2>
          <dl className="divide-y divide-line [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:py-2 [&_dt]:text-ink-2 [&_dd]:text-right">
            <div><dt>{w("মালিক", "Owner")}</dt><dd>{shop.owner?.name}</dd></div>
            <div><dt>{w("মোবাইল", "Phone")}</dt><dd className="num">{shop.owner && <a className="underline underline-offset-2" href={`tel:${shop.owner.phone}`}>{shop.owner.phone}</a>}</dd></div>
            <div><dt>{w("ধরন", "Type")}</dt><dd>{t(`type.${shop.business_type}` as StringKey)}</dd></div>
            {shop.address && <div><dt>{w("ঠিকানা", "Address")}</dt><dd>{shop.address}</dd></div>}
            <div><dt>{w("খুলেছে", "Joined")}</dt><dd>{fullDay(shop.created_at)}</dd></div>
            <div><dt>{w("শেষ ব্যবহার", "Last used")}</dt><dd>{shop.last_used_on ? fullDay(shop.last_used_on) : "–"}</dd></div>
            <div><dt>{w("প্ল্যান", "Plan")}</dt><dd><Tag tone={tones[shop.plan.status]}>{planName(shop.plan)}, {t(`sub.status.${shop.plan.status}`)}</Tag>{shop.plan.ends_at && <span className="block">{fullDay(shop.plan.ends_at)}</span>}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-ink-2">{w("দোকানের বিক্রি, স্টক ও বাকির হিসাব এখান থেকে দেখা যায় না।", "The shop's sales, stock and Baki cannot be seen from here.")}</p>
        </section>
        <section>
          <h2 className={heading}>{w("বিল", "Bills")}</h2>
          <ul className="divide-y divide-line">
            {shop.invoices.length === 0 && <li className="py-3 text-ink-2">{w("কোনো বিল নেই।", "No bills.")}</li>}
            {shop.invoices.map((bill) => <li key={bill.id} className="flex justify-between gap-4 py-2"><span className="num whitespace-normal">{bill.number}, {billPlan(bill.plan_id)}, {count(bill.months)} {w("মাস", "months")}, {day(bill.created_at)} <Tag tone={bill.status === "paid" ? "green" : "neutral"}>{{ paid: w("পরিশোধ", "Paid"), open: w("বাকি", "Open"), void: w("বাতিল", "Void") }[bill.status]}</Tag></span><span className="num font-medium">{money(bill.amount)}</span></li>)}
          </ul>
        </section>
        <section>
          <h2 className={heading}>{w("প্রশ্ন", "Questions")}</h2>
          <ul className="divide-y divide-line">
            {shop.tickets.length === 0 && <li className="py-3 text-ink-2">{w("কোনো প্রশ্ন নেই।", "No questions.")}</li>}
            {shop.tickets.map((ticket) => <li key={ticket.id} className="py-2"><Link className="text-green underline underline-offset-2" href={`/admin/tickets?id=${ticket.id}`}>{ticket.subject}</Link>, {t(`support.${ticket.status}`)}</li>)}
          </ul>
        </section>
        <section>
          <h2 className={heading}>{w("আমরা যা করেছি", "What we did")}</h2>
          {shop.events.length === 0 ? <p className="py-3 text-ink-2">{w("কিছু করা হয়নি।", "Nothing yet.")}</p> : <Events events={shop.events} />}
        </section>
      </div>
      {dialog === "days" && <DaysForm shop={shop} onClose={() => setDialog(null)} />}
      {dialog === "block" && <ReasonDialog title={w("দোকান বন্ধ করুন", "Block shop")} body={w("দোকানের কেউ আর ঢুকতে পারবেন না। ডেটা মোছা হবে না, পরে আবার খুলে দেওয়া যাবে।", "Nobody from this shop can enter any more. No data is deleted, and you can unblock it later.")} label={w("কারণ", "Reason")} action={w("দোকান বন্ধ করুন", "Block shop")} busy={block.isPending} error={block.error} onClose={() => setDialog(null)} onConfirm={(reason) => block.mutate(reason)} />}
    </>
  );
}

/** The last 30 days as marks: filled when the shop was used. Days before counting began, or before the shop came, are left open. */
function DaysUsed({ days, since, joined }: { days: string[]; since: string | null; joined: string }) {
  const { w, count, day } = useWords();
  const used = new Set(days);
  const from = [since ?? dhakaDate(), dhakaDate(0, joined)].sort()[1];
  const all = Array.from({ length: 30 }, (_, i) => dhakaDate(i - 29));
  const counted = all.filter((date) => date >= from).length;
  return (
    <div>
      <p className="mb-2"><strong className="font-semibold">{w(`${count(counted)} দিনের ${count(used.size)} দিন ব্যবহার করেছে`, `Used on ${used.size} of ${counted} days`)}</strong> <span className="text-sm text-ink-2">{counted < 30 && w(`${day(from)} থেকে গোনা`, `counted from ${day(from)}`)}</span></p>
      <div aria-hidden className="flex gap-0.5">{all.map((date) => <span key={date} title={day(date)} className={clsx("h-6 w-2 rounded-[2px] sm:w-2.5", used.has(date) ? "bg-green" : date < from ? "border border-line" : "bg-line-strong")} />)}</div>
    </div>
  );
}

function DaysForm({ shop, onClose }: { shop: Detail; onClose: () => void }) {
  const { w, planName } = useWords();
  const toast = useToast();
  const [plan, setPlan] = useState(shop.plans.some((p) => p.id === shop.plan.id) ? shop.plan.id : shop.plans[0].id);
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const parsed = Number(parseNumber(days, 0) ?? 0);
  const save = useSave(() => api("POST", `admin/shops/${shop.id}/days`, { plan, days: parsed, reason: reason.trim() }), { onSuccess: () => { toast(w("সেভ হয়েছে", "Saved")); onClose(); } });
  return (
    <Dialog title={w("ফ্রি দিন দিন", "Give free days")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <SelectField label={w("প্ল্যান", "Plan")} value={plan} onChange={setPlan}>{shop.plans.map((p) => <option key={p.id} value={p.id}>{planName(p)}</option>)}</SelectField>
        <NumberField decimals={0} label={w("কত দিন", "Days")} value={days} onChange={setDays} />
        <TextField required label={w("কেন", "Why")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={parsed < 1 || parsed > 365 || !reason.trim()}>{w("দিন", "Give")}</Button>
      </form>
    </Dialog>
  );
}
