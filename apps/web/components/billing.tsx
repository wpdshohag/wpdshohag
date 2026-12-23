"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, type PlanStatus } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { useSave, useSession } from "@/lib/session";
import { useToast } from "./providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, PageHead, Tag, TextField } from "./ui";

type Limited = "products" | "staff" | "branches" | "sms" | "questions";
type Offer = { id: string; name_bn: string; name_en: string; monthly_price: string; max_products: number | null; max_staff: number | null; max_branches: number | null; monthly_sms: number; monthly_questions: number; features: string[] };
type Payment = { id: string; gateway: string; status: "started" | "waiting" | "paid" | "refused" | "failed"; amount: string; transaction_id: string | null; note: string | null };
type Bill = { id: string; number: string; plan: string; months: number; amount: string; status: "open" | "paid" | "void"; period_until: string | null; created_at: string; payment: Payment | null };
type State = {
  current: { plan: string; status: PlanStatus; ends_at: string | null }; usage: Record<Limited, number>; plans: Offer[]; months: number[]; assistant: boolean;
  gateways: { sslcommerz?: { test_mode: boolean }; transfer?: { numbers: Partial<Record<"bkash" | "nagad", string>> } }; invoices: Bill[];
};
const paymentTone = { started: "neutral", waiting: "amber", paid: "green", refused: "khata", failed: "khata" } as const;

export function Billing() {
  const { t, fullDay, money, count, language, day } = useI18n();
  const { can } = useSession();
  const returned = useSearchParams().get("payment");
  const [buying, setBuying] = useState<Offer | null>(null);
  const mayPay = can("manage_shop");
  const view = useQuery({ queryKey: ["billing"], enabled: mayPay, queryFn: () => api<{ data: State }>("GET", "billing").then((r) => r.data) });
  const check = useSave((id: string) => api<{ data: Payment }>("POST", `billing/payments/${id}/check`));
  // Back from the payment page: ask our server, never the address bar, what happened.
  const asked = useRef(false);
  const { mutate } = check;
  useEffect(() => {
    if (returned && mayPay && !asked.current) { asked.current = true; mutate(returned); }
  }, [returned, mayPay, mutate]);

  if (!mayPay) return <><PageHead title={t("nav.subscription")} /><Empty title={t("sub.owner_only")} hint={t("sub.promise")} /></>;
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const { current, usage, plans, invoices, assistant } = view.data;
  const name = (offer: Offer) => (language === "bn" ? offer.name_bn : offer.name_en);
  const running = plans.find((p) => p.id === current.plan)!;
  const over = current.status === "ended" || current.status === "grace";
  const use = (label: Limited, limit: number | null) => (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt>{t(`sub.${label}`)}</dt>
      <dd className={clsx("num font-medium", limit !== null && usage[label] >= limit && limit > 0 && "text-khata")}>{limit === null ? t("sub.no_limit", { used: usage[label] }) : t("sub.of", { used: usage[label], limit })}</dd>
    </div>
  );
  const amount = (value: number | null) => (value === null ? t("sub.unlimited") : count(value));
  const cell = "num px-3 py-3 text-right";

  return (
    <>
      <PageHead title={t("nav.subscription")} />
      {(check.data || check.error) && (
        <div className="px-4 pb-4 lg:px-8">
          {check.error ? <ErrorNote error={check.error} /> : <p role="status" className={clsx("rounded-md px-3 py-2 font-medium", check.data!.data.status === "paid" ? "bg-green-soft text-green-deep" : "bg-amber-soft text-amber")}>{t(`sub.result.${check.data!.data.status === "refused" ? "failed" : check.data!.data.status}`)}</p>}
        </div>
      )}
      <section className="border-y border-line bg-sheet px-4 py-6 lg:grid lg:grid-cols-2 lg:gap-12 lg:px-8">
        <div>
          <p className={over ? "font-medium text-khata" : "text-ink-2"}>{t(`sub.status.${current.status}`)}</p>
          <h2 className="text-3xl font-bold">{name(running)}</h2>
          {current.ends_at && <p className="mt-1 text-lg">{t(over ? "sub.ended_on" : "sub.until", { date: fullDay(current.ends_at) })}</p>}
          <p className="mt-4 max-w-prose text-ink-2">{t("sub.promise")}</p>
        </div>
        <div className="max-lg:mt-6">
          <h2 className="font-semibold">{t("sub.usage")}</h2>
          <dl className="divide-y divide-line">{use("products", running.max_products)}{use("staff", running.max_staff)}{use("branches", running.max_branches)}{use("sms", running.monthly_sms)}{assistant && running.monthly_questions > 0 && use("questions", running.monthly_questions)}</dl>
        </div>
      </section>

      <h2 className="px-4 pt-8 pb-3 text-xl font-semibold lg:px-8">{t("sub.plans")}</h2>
      <div className="border-y border-line bg-sheet">
        <table className="w-full max-md:hidden">
          <thead className="border-b border-line-strong text-sm text-ink-2"><tr><th className="py-2 pl-8 text-left font-medium">{t("sub.plan")}</th><th className="px-3 text-right font-medium">{t("sub.month")}</th><th className="px-3 text-right font-medium">{t("sub.products")}</th><th className="px-3 text-right font-medium">{t("sub.staff")}</th><th className="px-3 text-right font-medium">{t("sub.branches")}</th><th className="px-3 text-right font-medium">SMS</th>{assistant && <th className="px-3 text-right font-medium">{t("sub.questions")}</th>}<th className="pr-8" /></tr></thead>
          <tbody className="divide-y divide-line">
            {plans.map((offer) => (
              <tr key={offer.id} className={offer.id === current.plan ? "bg-green-soft" : undefined}>
                <th scope="row" className="py-3 pl-8 text-left text-lg font-semibold">{name(offer)} {offer.id === current.plan && <Tag tone="green">{t("sub.current")}</Tag>}{offer.features.includes("auto_reminders") && <span className="block text-sm font-normal text-ink-2">{t("sub.auto_reminders")}</span>}</th>
                <td className={clsx(cell, "text-lg font-semibold")}>{money(offer.monthly_price)}</td><td className={cell}>{amount(offer.max_products)}</td><td className={cell}>{amount(offer.max_staff)}</td><td className={cell}>{amount(offer.max_branches)}</td><td className={cell}>{count(offer.monthly_sms)}</td>{assistant && <td className={cell}>{count(offer.monthly_questions)}</td>}
                <td className="py-2 pr-8 text-right">{!isZero(offer.monthly_price) && <Buy {...{ offer, current, name, onClick: () => setBuying(offer) }} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="divide-y divide-line md:hidden">
          {plans.map((offer) => (
            <li key={offer.id} className={clsx("px-4 py-4", offer.id === current.plan && "bg-green-soft")}>
              <p className="flex items-baseline justify-between gap-3"><span className="text-lg font-semibold">{name(offer)} {offer.id === current.plan && <Tag tone="green">{t("sub.current")}</Tag>}</span><span><span className="num text-xl font-bold">{money(offer.monthly_price)}</span> <span className="text-sm text-ink-2">{t("sub.month")}</span></span></p>
              <p className="num mt-1 whitespace-normal text-ink-2">{t("sub.products")}: {amount(offer.max_products)}, {t("sub.staff")}: {amount(offer.max_staff)}, {t("sub.branches")}: {amount(offer.max_branches)}, SMS: {t("sub.per_month", { count: offer.monthly_sms })}{assistant && offer.monthly_questions > 0 && `, ${t("sub.questions")}: ${t("sub.per_month", { count: offer.monthly_questions })}`}</p>
              {offer.features.includes("auto_reminders") && <p className="text-ink-2">{t("sub.auto_reminders")}</p>}
              {!isZero(offer.monthly_price) && <div className="mt-3"><Buy {...{ offer, current, name, onClick: () => setBuying(offer) }} /></div>}
            </li>
          ))}
        </ul>
      </div>

      <h2 className="px-4 pt-8 pb-3 text-xl font-semibold lg:px-8">{t("sub.bills")}</h2>
      {invoices.length === 0 ? <p className="border-y border-line bg-sheet px-4 py-5 text-ink-2 lg:px-8">{t("sub.no_bills")}</p> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {invoices.map((bill) => {
            const offer = plans.find((p) => p.id === bill.plan);
            return (
              <li key={bill.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-8">
                <div className="min-w-0 flex-1 max-sm:basis-full">
                  <p className="font-medium">{offer && name(offer)}, {t("sub.months", { count: bill.months })}</p>
                  <p className="num text-sm whitespace-normal text-ink-2">{day(bill.created_at)}, {bill.number}{bill.status === "paid" && bill.period_until && `, ${t("sub.until", { date: fullDay(bill.period_until) })}`}{bill.payment?.note && `, ${bill.payment.note}`}</p>
                </div>
                {bill.payment && <Tag tone={paymentTone[bill.payment.status]}>{t(`sub.pay.${bill.payment.status}`)}</Tag>}
                <span className="num w-20 text-right font-semibold max-sm:ml-auto">{money(bill.amount)}</span>
                {bill.payment?.status === "started" && <Button busy={check.isPending} onClick={() => check.mutate(bill.payment!.id)}>{t("sub.check")}</Button>}
              </li>
            );
          })}
        </ul>
      )}
      {buying && <PayForm offer={buying} state={view.data} name={name(buying)} onClose={() => setBuying(null)} />}
    </>
  );
}

function Buy({ offer, current, name, onClick }: { offer: Offer; current: State["current"]; name: (offer: Offer) => string; onClick: () => void }) {
  const { t } = useI18n();
  const renews = offer.id === current.plan && current.status !== "trial";
  return <Button look={offer.id === current.plan ? "primary" : "plain"} className="max-md:w-full" onClick={onClick}>{renews ? t("sub.renew") : t("sub.choose", { plan: name(offer) })}</Button>;
}

function PayForm({ offer, state, name, onClose }: { offer: Offer; state: State; name: string; onClose: () => void }) {
  const { t, money, fullDay, count } = useI18n();
  const toast = useToast();
  const { sslcommerz, transfer } = state.gateways;
  const numbers = Object.entries(transfer?.numbers ?? {}) as ["bkash" | "nagad", string][];
  const [months, setMonths] = useState("1");
  const [gateway, setGateway] = useState<"sslcommerz" | "transfer">(sslcommerz ? "sslcommerz" : "transfer");
  const [channel, setChannel] = useState<"bkash" | "nagad">(numbers[0]?.[0] ?? "bkash");
  const [sender, setSender] = useState("");
  const [trx, setTrx] = useState("");
  const quote = useQuery({
    queryKey: ["billing", "quote", offer.id, months], placeholderData: (previous) => previous,
    queryFn: () => api<{ data: { amount: string; from: string; until: string; carried_days: number } }>("POST", "billing/quote", { plan: offer.id, months: Number(months) }).then((r) => r.data),
  });
  const pay = useSave(() => api<{ data: { redirect: string | null } }>("POST", "billing/pay", { plan: offer.id, months: Number(months), gateway, ...(gateway === "transfer" && { channel, sender, transaction_id: trx }) }), {
    onSuccess: ({ data }) => { if (data.redirect) window.location.assign(data.redirect); else { toast(t("sub.transfer.sent")); onClose(); } },
  });
  const ready = !!quote.data && !quote.isPlaceholderData && (gateway === "sslcommerz" || (!!normalizePhone(sender) && /^\s*[A-Za-z0-9]{6,20}\s*$/.test(trx)));
  return (
    <Dialog title={t("sub.choose", { plan: name })} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); pay.mutate(); }}>
        <Choice label={t("sub.how_long")} value={months} onChange={setMonths} options={state.months.map((value) => ({ value: String(value), label: t("sub.months", { count: value }) }))} />
        <ErrorNote error={quote.error} />
        {quote.data && (
          <div className="border-y border-line-strong py-3">
            <p className="flex items-baseline justify-between"><span className="text-lg font-semibold">{t("sub.to_pay")}</span><span className="num text-3xl font-bold">{money(quote.data.amount)}</span></p>
            <p className="text-ink-2">{t("sub.runs", { from: fullDay(quote.data.from), until: fullDay(quote.data.until) })}</p>
            {quote.data.carried_days > 0 && <p className="text-green-deep">{t("sub.carried", { count: count(quote.data.carried_days) })}</p>}
          </div>
        )}
        {!sslcommerz && !transfer ? <p className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("sub.gateway.none")}</p> : (
          <>
            {sslcommerz && transfer && <Choice label={t("sub.gateway")} value={gateway} onChange={setGateway} options={[{ value: "sslcommerz", label: t("sub.gateway.sslcommerz") }, { value: "transfer", label: t("sub.gateway.transfer") }]} />}
            {gateway === "sslcommerz" && sslcommerz?.test_mode && <p className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("sub.gateway.test")}</p>}
            {gateway === "transfer" && transfer && (
              <div className="space-y-4">
                {numbers.length > 1 && <Choice label={t("sub.gateway")} value={channel} onChange={setChannel} options={numbers.map(([value]) => ({ value, label: t(`method.${value}`) }))} />}
                <p>{t("sub.send_to", { amount: quote.data ? money(quote.data.amount) : "", method: t(`method.${channel}`) })}<span className="num block text-2xl font-bold tracking-wide select-all">{transfer.numbers[channel]}</span></p>
                <TextField type="tel" required label={t("sub.sender")} value={sender} onChange={setSender} />
                <TextField required autoCapitalize="characters" autoComplete="off" label={t("sub.trx")} hint={t("sub.trx.hint")} value={trx} onChange={setTrx} maxLength={20} />
              </div>
            )}
            <ErrorNote error={pay.error} />
            <Button type="submit" look="primary" className="w-full text-lg" busy={pay.isPending} disabled={!ready}>{t(gateway === "sslcommerz" ? "sub.go_pay" : "sub.send_details")}</Button>
          </>
        )}
      </form>
    </Dialog>
  );
}
