"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, type Delivery, type DeliveryStatus, type Method, type Page, type Party, type Sale } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, parseNumber } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { newClientId, useSave, useSession } from "@/lib/session";
import { Paper, paperCell } from "./paper";
import { useToast } from "./providers";
import { Button, buttonClass, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, ReasonDialog, SearchBox, Tag, TextArea, TextField, useFieldError, useMethodOptions } from "./ui";

type Owing = { courier: string; deliveries: number; amount: string };
type List = Page<Delivery, { counts: Partial<Record<DeliveryStatus, number>>; couriers: Owing[]; names: string[] }>;
export const deliveryTone = { packed: "amber", sent: "amber", delivered: "khata", settled: "green", returned: "neutral", cancelled: "neutral" } as const;
const FILTERS = ["packed", "sent", "delivered", "settled", "returned"] as const;
const plain = (amount: string) => amount.replace(/\.00$/, "");

export function Deliveries() {
  const { t, money, day, count } = useI18n();
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | (typeof FILTERS)[number]>("all");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"parcels" | "received">("parcels");
  const [open, setOpen] = useState<Delivery | null>(null);
  const [settling, setSettling] = useState<Owing | null>(null);
  const query = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: ["deliveries", query, status, page], placeholderData: (previous) => previous,
    queryFn: () => api<List>("GET", `deliveries?${new URLSearchParams({ search: query, status: status === "all" ? "" : status, page: String(page) })}`),
  });
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  const { data, meta } = list.data;
  const none = Object.keys(meta.counts).length === 0;
  return (
    <>
      <PageHead title={t("delivery.title")} />
      {none ? <Empty title={t("delivery.empty")} hint={t("delivery.empty.hint")}><Link href="/sales" className={buttonClass("primary")}>{t("nav.sales")}</Link></Empty> : (
        <>
          {meta.couriers.length > 0 && (
            <section className="mb-5 border-y border-line bg-sheet">
              <h2 className="px-4 pt-3 font-semibold lg:px-8">{t("delivery.owing")}</h2>
              <ul className="divide-y divide-line">
                {meta.couriers.map((row) => (
                  <li key={row.courier} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 lg:px-8">
                    <span className="min-w-0 flex-1"><span className="block truncate text-lg leading-snug font-medium">{row.courier}</span><span className="text-sm text-ink-2">{t("delivery.count", { count: row.deliveries })}</span></span>
                    <span className="num text-lg font-semibold">{money(row.amount)}</span>
                    {can("manage_cash") && <Button onClick={() => setSettling(row)}>{t("delivery.settle")}</Button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {can("manage_cash") && <div className="px-4 pb-4 lg:px-8"><Choice hideLabel label={t("common.show")} value={tab} onChange={setTab} options={[{ value: "parcels", label: t("delivery.parcels") }, { value: "received", label: t("delivery.received") }]} /></div>}
          {tab === "received" ? <Settlements /> : (
            <>
              <div className="flex flex-wrap gap-2 px-4 pb-4 lg:px-8">
                <SearchBox value={search} placeholder={t("delivery.search")} onChange={(v) => { setSearch(v); setPage(1); }} />
                <Choice hideLabel label={t("common.show")} value={status} onChange={(v) => { setStatus(v); setPage(1); }}
                  options={[{ value: "all", label: t("common.all") }, ...FILTERS.filter((s) => meta.counts[s] || s === status).map((value) => ({ value, label: `${t(`delivery.${value}`)} ${count(meta.counts[value] ?? 0)}` }))]} />
              </div>
              {data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
                <ul className="divide-y divide-line border-y border-line bg-sheet">
                  {data.map((parcel) => (
                    <li key={parcel.id} className="relative flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
                      <span className="min-w-0 flex-1">
                        <button type="button" className="block max-w-full truncate text-left text-lg leading-snug font-medium after:absolute after:inset-0" onClick={() => setOpen(parcel)}>{parcel.recipient}</button>
                        <span className="num block truncate text-sm text-ink-2">{[parcel.courier, parcel.sale?.number, day(parcel.created_at)].join(", ")}</span>
                      </span>
                      <Tag tone={deliveryTone[parcel.status]}>{t(`delivery.${parcel.status}`)}</Tag>
                      <span className="num w-20 text-right text-lg font-semibold sm:w-24">{isZero(parcel.cod_amount) ? <span className="text-sm font-normal text-ink-2">{t("delivery.prepaid")}</span> : money(parcel.cod_amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Pager {...meta} onChange={setPage} />
            </>
          )}
        </>
      )}
      {open && <DeliveryDialog delivery={open} onClose={() => setOpen(null)} />}
      {settling && <SettleForm owing={settling} onClose={() => setSettling(null)} />}
    </>
  );
}

type Step = "sent" | "delivered" | "undelivered" | "cancelled" | "returned";
/** One parcel: where it goes, and the next step it can take. */
export function DeliveryDialog({ delivery, onClose }: { delivery: Delivery; onClose: () => void }) {
  const { t, money, fullDay } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [returning, setReturning] = useState(false);
  const move = useSave((body: { to: Step; reason?: string }) => api("POST", `deliveries/${delivery.id}/move`, body), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  if (editing) return <DeliveryForm delivery={delivery} saleId={delivery.sale_id} due={null} onClose={onClose} />;
  if (returning) return <ReasonDialog title={t("delivery.to.returned")} body={t("delivery.returned.body")} label={t("sales.reverse.reason")} action={t("delivery.to.returned")} busy={move.isPending} error={move.error} onClose={() => setReturning(false)} onConfirm={(reason) => move.mutate({ to: "returned", reason })} />;
  const open = delivery.status === "packed" || delivery.status === "sent";
  const step = (to: Step, look: "primary" | "plain" = "plain") => <Button look={look} disabled={move.isPending} onClick={() => move.mutate({ to })}>{t(`delivery.to.${to}`)}</Button>;
  const dates = ([["delivery.packed", delivery.created_at], ["delivery.sent", delivery.sent_at], ["delivery.delivered", delivery.delivered_at]] as const).filter(([, at]) => at);
  return (
    <Dialog title={delivery.recipient} onClose={onClose}>
      <div className="space-y-4">
        <p className="flex items-center justify-between gap-3"><Tag tone={deliveryTone[delivery.status]}>{t(`delivery.${delivery.status}`)}</Tag><span className="num text-2xl font-bold">{isZero(delivery.cod_amount) ? t("delivery.prepaid") : money(delivery.cod_amount)}</span></p>
        <div>
          <a className="num inline-flex min-h-11 items-center text-lg font-medium text-brand-ink underline underline-offset-4" href={`tel:${delivery.phone}`}>{delivery.phone}</a>
          <p className="whitespace-pre-line">{delivery.address}</p>
          {delivery.note && <p className="mt-1 text-ink-2">{delivery.note}</p>}
        </div>
        <dl className="divide-y divide-line border-y border-line">
          <div className="flex justify-between gap-4 py-2"><dt className="text-ink-2">{t("delivery.courier")}</dt><dd className="text-right font-medium">{delivery.courier}{delivery.tracking && <span className="num block font-normal select-all">{delivery.tracking}</span>}</dd></div>
          {dates.map(([label, at]) => <div key={label} className="flex justify-between gap-4 py-2"><dt className="text-ink-2">{t(label)}</dt><dd className="num">{fullDay(at!)}</dd></div>)}
        </dl>
        <p className="flex flex-wrap gap-x-5">
          <Link className="py-2 font-medium text-brand-ink underline underline-offset-4" href={`/sales/view?id=${delivery.sale_id}`}>{t("pos.receipt")} {delivery.sale?.number}</Link>
          <Link className="py-2 font-medium text-brand-ink underline underline-offset-4" href={`/sales/challan?id=${delivery.sale_id}`}>{t("challan.title")}</Link>
        </p>
        <ErrorNote error={move.error} />
        {open && (
          <>
            {delivery.status === "sent" && !isZero(delivery.cod_amount) && <p className="text-ink-2">{t("delivery.delivered.hint")}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {delivery.status === "packed" && step("sent", "primary")}
              {step("delivered", delivery.status === "sent" ? "primary" : "plain")}
              <Button onClick={() => setEditing(true)}>{t("common.edit")}</Button>
              {can("reverse_sale") && <Button className="text-khata" onClick={() => setReturning(true)}>{t("delivery.to.returned")}</Button>}
              {step("cancelled")}
            </div>
          </>
        )}
        {delivery.status === "delivered" && step("undelivered")}
      </div>
    </Dialog>
  );
}

/** For a sale that goes out by courier. Without a delivery it makes one, otherwise it corrects it. */
export function DeliveryForm({ saleId, delivery, customer, due, onClose }: { saleId: string; delivery?: Delivery; customer?: { id: string; name: string } | null; due: string | null; onClose: () => void }) {
  const { t, money } = useI18n();
  const toast = useToast();
  const known = useQuery({ queryKey: ["customer", customer?.id, "address"], enabled: !!customer, queryFn: () => api<Page<unknown, { party: Party }>>("GET", `customers/${customer!.id}`).then((r) => r.meta.party) });
  const names = useQuery({ queryKey: ["deliveries", "names"], queryFn: () => api<List>("GET", "deliveries").then((r) => r.meta.names) });
  const [typed, setTyped] = useState<Partial<Record<"courier" | "tracking" | "recipient" | "phone" | "address" | "note" | "cod", string>>>({});
  const value = {
    courier: delivery?.courier ?? "", tracking: delivery?.tracking ?? "", note: delivery?.note ?? "", cod: plain(delivery?.cod_amount ?? due ?? "0"),
    recipient: delivery?.recipient ?? customer?.name ?? "", phone: delivery?.phone ?? known.data?.phone ?? "", address: delivery?.address ?? known.data?.address ?? "", ...typed,
  };
  const save = useSave(() => api(delivery ? "PATCH" : "POST", delivery ? `deliveries/${delivery.id}` : `sales/${saleId}/delivery`, {
    courier: value.courier.trim(), tracking: value.tracking.trim() || null, recipient: value.recipient.trim(), phone: value.phone, address: value.address.trim(), note: value.note.trim() || null, cod_amount: parseNumber(value.cod),
  }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const set = (field: keyof typeof typed) => (next: string) => { setTyped((all) => ({ ...all, [field]: next })); save.reset(); };
  const error = useFieldError(save.error);
  const ready = value.courier.trim() && value.recipient.trim() && value.address.trim() && normalizePhone(value.phone) && parseNumber(value.cod);
  return (
    <Dialog title={t(delivery ? "delivery.edit" : "delivery.make")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField required list="couriers" label={t("delivery.courier")} hint={t("delivery.courier.hint")} value={value.courier} onChange={set("courier")} maxLength={60} error={error("courier")} />
        <datalist id="couriers">{names.data?.map((name) => <option key={name} value={name} />)}</datalist>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField required label={t("delivery.recipient")} value={value.recipient} onChange={set("recipient")} maxLength={120} />
          <TextField required type="tel" label={t("common.phone")} value={value.phone} onChange={set("phone")} error={error("phone")} />
        </div>
        <TextArea rows={2} label={t("delivery.address")} value={value.address} onChange={set("address")} error={error("address")} />
        <NumberField required label={t("delivery.cod")} hint={due !== null && !isZero(due) ? t("delivery.cod.due", { due: money(due) }) : undefined} value={value.cod} onChange={set("cod")} error={error("cod_amount")} />
        <TextField optional autoComplete="off" label={t("delivery.tracking")} value={value.tracking} onChange={set("tracking")} maxLength={80} />
        <TextField optional label={t("common.note")} placeholder={t("delivery.note.example")} value={value.note} onChange={set("note")} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!ready}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}

/** Every delivered parcel of one courier that is still waiting for its money. */
async function waiting(courier: string): Promise<Delivery[]> {
  const rows: Delivery[] = [];
  for (let page = 1; ; page++) {
    const { data, meta } = await api<List>("GET", `deliveries?${new URLSearchParams({ status: "delivered", courier, page: String(page) })}`);
    rows.push(...data);
    if (page >= meta.pages || rows.length >= 200) return rows.slice(0, 200);
  }
}

function SettleForm({ owing, onClose }: { owing: Owing; onClose: () => void }) {
  const { t, money, day } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [left, setLeft] = useState<string[]>([]);
  const [charge, setCharge] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [reference, setReference] = useState("");
  const parcels = useQuery({ queryKey: ["deliveries", "waiting", owing.courier], queryFn: () => waiting(owing.courier) });
  const chosen = (parcels.data ?? []).filter((parcel) => !left.includes(parcel.id));
  const gross = chosen.reduce((sum, parcel) => sum + paisa(parcel.cod_amount), 0n);
  const cost = charge === "" ? "0" : parseNumber(charge);
  const received = gross - paisa(cost ?? "0");
  const save = useSave(() => api("POST", "settlements", { client_id: clientId, deliveries: chosen.map((d) => d.id), charge: cost, method, reference: reference.trim() || null }), { onSuccess: () => { toast(t("delivery.settled.done")); onClose(); } });
  return (
    <Dialog title={t("delivery.settle.from", { courier: owing.courier })} onClose={onClose}>
      {parcels.error ? <LoadError error={parcels.error} retry={() => parcels.refetch()} /> : !parcels.data ? <Loading rows={3} /> : (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <fieldset>
            <legend className="mb-1 text-ink-2">{t("delivery.settle.lead")}</legend>
            <ul className="max-h-60 divide-y divide-line overflow-y-auto border-y border-line">
              {parcels.data.map((parcel) => (
                <li key={parcel.id}><label className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5">
                  <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={!left.includes(parcel.id)} onChange={(e) => setLeft(e.target.checked ? left.filter((id) => id !== parcel.id) : [...left, parcel.id])} />
                  <span className="min-w-0 flex-1"><span className="block truncate leading-snug">{parcel.recipient}</span><span className="num text-sm text-ink-2">{parcel.sale?.number}, {day(parcel.delivered_at!)}</span></span>
                  <span className="num font-medium">{money(parcel.cod_amount)}</span>
                </label></li>
              ))}
            </ul>
          </fieldset>
          <NumberField data-focus optional label={t("delivery.charge")} hint={t("delivery.charge.hint")} value={charge} onChange={(v) => { setCharge(v); save.reset(); }} />
          <p className="flex items-baseline justify-between"><span className="text-lg font-semibold">{t("delivery.in_hand")}</span><strong className="num text-3xl font-bold">{money(fromPaisa(received < 0n ? 0n : received))}</strong></p>
          <Choice label={t("method.label")} value={method} options={methods} onChange={setMethod} />
          {method !== "cash" && <TextField optional autoComplete="off" label={t("sub.trx")} value={reference} onChange={setReference} maxLength={60} />}
          <ErrorNote error={save.error} />
          <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={chosen.length === 0 || cost === null || received < 0n}>{t("delivery.settle.save")}</Button>
        </form>
      )}
    </Dialog>
  );
}

type Settlement = { id: string; number: string; courier: string; gross: string; charge: string; received: string; method: Method; reference: string | null; status: "posted" | "reversed"; occurred_at: string; user: string; sales: string[] };
function Settlements() {
  const { t, money, day } = useI18n();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [undoing, setUndoing] = useState<Settlement | null>(null);
  const list = useQuery({ queryKey: ["deliveries", "settlements", page], placeholderData: (previous) => previous, queryFn: () => api<Page<Settlement>>("GET", `settlements?page=${page}`) });
  const undo = useSave((reason: string) => api("POST", `settlements/${undoing!.id}/reverse`, { reason }), { onSuccess: () => { toast(t("common.saved")); setUndoing(null); } });
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading rows={3} />;
  return (
    <>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {list.data.data.length === 0 && <li className="px-4 py-6 text-ink-2 lg:px-8">{t("delivery.received.empty")}</li>}
        {list.data.data.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 lg:px-8">
            <span className={clsx("min-w-0 flex-1 max-sm:basis-full", row.status === "reversed" && "text-ink-3")}>
              <span className={clsx("block text-lg leading-snug font-medium", row.status === "reversed" && "line-through")}>{row.courier}</span>
              <span className="num block text-sm whitespace-normal">{[row.number, day(row.occurred_at), t("delivery.count", { count: row.sales.length }), t(`method.${row.method}`), row.reference].filter(Boolean).join(", ")}{!isZero(row.charge) && `, ${t("delivery.charge")} ${money(row.charge)}`}</span>
            </span>
            <span className={clsx("num text-lg font-semibold", row.status === "reversed" && "text-ink-3 line-through")}>{money(row.received)}</span>
            {row.status === "posted" ? <Button look="quiet" className="text-khata max-sm:ml-auto" aria-label={`${t("common.cancel_entry")}: ${row.number}`} onClick={() => setUndoing(row)}>{t("common.cancel_entry")}</Button> : <Tag>{t("quote.cancelled")}</Tag>}
          </li>
        ))}
      </ul>
      <Pager {...list.data.meta} onChange={setPage} />
      {undoing && <ReasonDialog title={`${undoing.courier}, ${undoing.number}`} body={t("delivery.undo.body")} label={t("sales.reverse.reason")} action={t("common.cancel_entry")} busy={undo.isPending} error={undo.error} onClose={() => setUndoing(null)} onConfirm={(reason) => undo.mutate(reason)} />}
    </>
  );
}

/** The paper that goes with the goods. It has no prices, only what the courier must collect. */
export function Challan() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, count } = useI18n();
  const view = useQuery({ queryKey: ["sale", id], queryFn: () => api<{ data: Sale }>("GET", `sales/${id}`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const { delivery, ...sale } = view.data;
  const live = delivery && delivery.status !== "cancelled" && delivery.status !== "returned" ? delivery : null;
  return (
    <>
      <div className="no-print"><PageHead title={`${t("challan.title")} ${sale.number}`}><div className="flex flex-wrap gap-2"><Link href={`/sales/view?id=${id}`} className={buttonClass()}>{t("pos.receipt")}</Link><Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button></div></PageHead></div>
      <Paper shop={sale.shop} title={t("challan.title")} number={sale.number} date={sale.occurred_at} signatures={[t("paper.received_sign"), t("paper.shop_sign")]} facts={[
        [t("delivery.recipient"), <>{live?.recipient ?? sale.customer?.name ?? t("common.walkin")}<span className="num block font-normal">{live?.phone ?? sale.customer_phone}</span>{live && <span className="block font-normal whitespace-pre-line">{live.address}</span>}</>],
        ...(live ? [[t("delivery.courier"), <>{live.courier}{live.tracking && <span className="num block font-normal">{live.tracking}</span>}</>] as [string, React.ReactNode]] : []),
        ...(live && !isZero(live.cod_amount) ? [[t("delivery.cod"), <span key="cod" className="num text-xl font-bold">{money(live.cod_amount)}</span>] as [string, React.ReactNode]] : []),
      ]}>
        <table className="w-full">
          <thead className="text-left text-sm"><tr className="border-b border-current"><th className="py-1.5 pr-2 font-medium">#</th><th className="font-medium">{t("product.name")}</th><th className="text-right font-medium">{t("pos.quantity")}</th></tr></thead>
          <tbody>
            {sale.items.map((item, index) => (
              <tr key={item.id} className="align-top"><td className={clsx(paperCell, "num pr-2")}>{count(index + 1)}</td><td className={paperCell}>{item.name}{item.serials.length > 0 && <span className="block text-sm break-words">{item.serials.join(", ")}</span>}</td><td className={clsx(paperCell, "num text-right")}>{quantity(item.quantity)} {unit(item.unit)}</td></tr>
            ))}
          </tbody>
        </table>
        {live?.note && <p className="mt-5">{live.note}</p>}
      </Paper>
    </>
  );
}
