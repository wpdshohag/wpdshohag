"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, PageHead, Pager, ReasonDialog } from "@/components/ui";
import { useWords, type PlanName } from "@/lib/admin";
import { api, type Page } from "@/lib/api";
import { useSave } from "@/lib/session";
import type { StringKey } from "@/lib/strings";

type Payment = {
  id: string; gateway: string; status: string; amount: string; channel: string | null; sender: string | null; transaction_id: string | null; details: Record<string, string> | null; note: string | null; created_at: string;
  /** Null when the shop was erased since. */
  shop: { id: string; name: string; phone: string | null } | null; invoice: { number: string; plan: PlanName; months: number; amount: string; status: string };
};

export default function AdminPayments() {
  const { w, money, day, time, count, t, planName } = useWords();
  const toast = useToast();
  const [status, setStatus] = useState<"waiting" | "paid" | "refused" | "started" | "failed">("waiting");
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<{ payment: Payment; received: boolean } | null>(null);
  const list = useQuery({ queryKey: ["admin", "payments", status, page], queryFn: () => api<Page<Payment>>("GET", `admin/payments?status=${status}&page=${page}`), placeholderData: (previous) => previous });
  const review = useSave((input: { id: string; received: boolean; note?: string }) => api("POST", `admin/payments/${input.id}/review`, input), { onSuccess: () => { setChosen(null); toast(w("সেভ হয়েছে", "Saved")); } });
  const way = (payment: Payment) => (payment.gateway === "transfer" && payment.channel ? t(`method.${payment.channel}` as StringKey) : [payment.gateway, payment.channel].filter(Boolean).join(", "));
  const problem = (payment: Payment) => ({ mismatch: w("টাকার অঙ্ক বা নম্বর মেলে না", "The amount or number does not match"), risk: w("গেটওয়ে কার্ডটিকে ঝুঁকিপূর্ণ বলেছে", "The gateway marked this card as risky"), paid_twice: w("একই বিলে দুবার টাকা এসেছে, ফেরত দিন", "Paid twice for one bill, return this one") }[payment.details?.problem ?? ""]);
  return (
    <>
      <PageHead title={w("টাকা", "Payments")} />
      <div className="px-4 pb-4 lg:px-8"><Choice hideLabel label={w("অবস্থা", "Status")} value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={[{ value: "waiting", label: w("মিলিয়ে দেখুন", "To check") }, { value: "paid", label: w("পাওয়া গেছে", "Received") }, { value: "refused", label: w("পাওয়া যায়নি", "Refused") }, { value: "started", label: w("শুরু করেছে", "Started") }, { value: "failed", label: w("হয়নি", "Failed") }]} /></div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.data.length === 0 ? <Empty title={w("কিছু নেই", "Nothing here")} hint={w("এই অবস্থায় কোনো পেমেন্ট নেই।", "There are no payments with this status.")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 lg:px-8">
              <p className="num w-28 text-2xl font-bold">{money(payment.amount)}</p>
              <div className="min-w-60 flex-1">
                <p>{payment.transaction_id && <span className="num text-lg font-semibold select-all">{payment.transaction_id}</span>} {way(payment)}{payment.sender && <span className="num">, {payment.sender}</span>}</p>
                <p className="text-ink-2">{payment.shop ? <Link className="text-brand-ink underline underline-offset-2" href={`/admin/shops?id=${payment.shop.id}`}>{payment.shop.name}</Link> : w("মুছে ফেলা দোকান", "Erased shop")}, {planName(payment.invoice.plan)}, {count(payment.invoice.months)} {w("মাস", "months")}, <span className="num whitespace-normal">{payment.invoice.number}, {day(payment.created_at)} {time(payment.created_at)}</span></p>
                {problem(payment) && <p className="font-medium text-khata">{problem(payment)}</p>}
                {payment.note && <p className="text-ink-2">{payment.note}</p>}
              </div>
              {payment.status === "waiting" && <div className="flex gap-2"><Button look="primary" onClick={() => setChosen({ payment, received: true })}>{w("টাকা পেয়েছি", "Received")}</Button><Button onClick={() => setChosen({ payment, received: false })}>{w("পাইনি", "Not found")}</Button></div>}
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pager {...list.data.meta} onChange={setPage} />}
      {chosen?.received && (
        <Dialog title={w("টাকা পেয়েছেন?", "Did the money arrive?")} onClose={() => { setChosen(null); review.reset(); }}>
          <div className="space-y-4">
            <p>{w(`${chosen.payment.shop?.name}-এর প্ল্যান সাথে সাথে চালু হবে। আগে নিজের ${way(chosen.payment)} অ্যাকাউন্টে ${money(chosen.payment.amount)} আর নম্বরটি মিলিয়ে নিন।`, `The plan of ${chosen.payment.shop?.name} starts at once. First find ${money(chosen.payment.amount)} and this number in your own ${way(chosen.payment)} account.`)}</p>
            <p className="num text-2xl font-bold select-all">{chosen.payment.transaction_id}</p>
            <ErrorNote error={review.error} />
            <Button look="primary" className="w-full" busy={review.isPending} onClick={() => review.mutate({ id: chosen.payment.id, received: true })}>{w("হ্যাঁ, পেয়েছি", "Yes, it arrived")}</Button>
          </div>
        </Dialog>
      )}
      {chosen && !chosen.received && <ReasonDialog title={w("টাকা পাননি?", "No money found?")} body={w("দোকানদার এই কারণটি দেখবেন।", "The shop will see this reason.")} label={w("কারণ", "Reason")} action={w("পাইনি", "Not found")} busy={review.isPending} error={review.error} onClose={() => { setChosen(null); review.reset(); }} onConfirm={(note) => review.mutate({ id: chosen.payment.id, received: false, note })} />}
    </>
  );
}
