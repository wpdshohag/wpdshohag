"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, ApiError, isUnreachable, type Method, type Page, type Party, type Plan } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, parseNumber } from "@/lib/money";
import { draftCustomer } from "@/lib/offline/local";
import { normalizePhone } from "@/lib/phone";
import { newClientId, useSave, useSession, useShopDetails } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { useToast } from "./providers";
import { Button, buttonClass, Choice, DateField, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, SearchBox, SelectField, TextArea, TextField, useFieldError, useMethodOptions } from "./ui";

export type PartyKind = "customer" | "supplier";
const text = (kind: PartyKind, key: string) => `${kind}.${key}` as StringKey;

/** Customers and suppliers share one screen: who owes, how much, and the ledger behind it. */
export function PartyList({ kind }: { kind: PartyKind }) {
  const { t, money, day } = useI18n();
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const params = useSearchParams();
  const [show, setShow] = useState<"all" | "due" | "promised">(kind === "customer" && params.get("filter") === "promised" ? "promised" : "all");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const query = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: [kind, "list", query, show, page],
    queryFn: () => api<Page<Party, { total_due: string; due_count: number }>>("GET", `${kind}s?${new URLSearchParams({ search: query, filter: show === "all" ? "" : show, page: String(page) })}`),
    placeholderData: (previous) => previous,
  });
  const mayAdd = kind === "supplier" || can("manage_customers");
  const add = mayAdd && <Button look="primary" onClick={() => setAdding(true)}>{t(text(kind, "add"))}</Button>;
  const blank = list.data?.meta.total === 0 && !query && show === "all";

  return (
    <>
      <PageHead title={t(kind === "customer" ? "nav.customers" : "nav.suppliers")}>{!blank && add}</PageHead>
      {kind === "customer" && !blank && <p className="px-4 pb-3 lg:px-8"><Link href="/customers/instalments" className="inline-flex min-h-10 items-center text-green underline underline-offset-4">{t("plan.title")}</Link></p>}
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : blank ? (
        <Empty title={t(text(kind, "empty"))} hint={t(text(kind, "empty.hint"))}>{add}</Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-4 pb-4 lg:px-8">
            <p>
              <span className="block text-ink-2">{t(text(kind, "total_due"))}, {t(text(kind, "due_count"), { count: list.data.meta.due_count })}</span>
              <strong className="num text-3xl leading-tight font-bold text-khata">{money(list.data.meta.total_due)}</strong>
            </p>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap sm:[&_input[type=search]]:w-72">
              <SearchBox value={search} placeholder={t("pos.customer.find")} onChange={(v) => { setSearch(v); setPage(1); }} />
              <Choice hideLabel label={t("common.show")} value={show} onChange={(v) => { setShow(v); setPage(1); }}
                options={[{ value: "all", label: t("common.all") }, { value: "due", label: t(text(kind, "only_due")) }, ...(kind === "customer" ? [{ value: "promised" as const, label: t("customer.filter.promised") }] : [])]} />
            </div>
          </div>
          {list.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
            <ul className="divide-y divide-line border-y border-line bg-sheet">
              {list.data.data.map((party) => (
                <li key={party.id}>
                  <Link href={`/${kind}s/view?id=${party.id}`} className="flex min-h-16 items-center justify-between gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
                    <span className="min-w-0">
                      <span className="block truncate text-lg leading-snug font-medium">{party.name}</span>
                      <span className="num text-ink-2">{party.phone ?? party.address}</span>
                      {party.due_date && !party.balance.startsWith("-") && !isZero(party.balance) && <span className={clsx("block text-sm", isPast(party.due_date) ? "font-medium text-khata" : "text-ink-2")}>{t("customer.promised", { date: day(party.due_date) })}</span>}
                    </span>
                    <Balance kind={kind} balance={party.balance} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
      {adding && <PartyForm kind={kind} onClose={() => setAdding(false)} />}
    </>
  );
}

function Balance({ kind, balance, large }: { kind: PartyKind; balance: string; large?: boolean }) {
  const { t, money } = useI18n();
  const size = large ? "text-4xl leading-tight font-bold" : "text-lg font-semibold";
  if (isZero(balance)) return <span className={large ? "text-xl font-medium text-ink-2" : "text-ink-3"}>{large ? t("party.balance.clear") : money("0")}</span>;
  const advance = balance.startsWith("-");
  return (
    <span className={clsx(!large && "text-right")}>
      {(large || advance) && <span className="block text-ink-2">{t(advance ? (kind === "customer" ? "party.balance.advance" : "supplier.balance.advance") : kind === "customer" ? "party.balance.due" : "supplier.balance.due")}</span>}
      <span className={clsx("num", size, advance ? "text-green" : "text-khata")}>{money(balance.replace("-", ""))}</span>
    </span>
  );
}

type Entry = { id: string; type: string; memo: string | null; occurred_at: string; debit: string; credit: string; balance: string; document: { id: string; number: string } | null };

export function PartyView({ kind }: { kind: PartyKind }) {
  const id = useSearchParams().get("id") ?? "";
  // The search at the top goes from one customer straight to another. Nothing of the first may stay on the page.
  return <PartyPage key={id} kind={kind} id={id} />;
}

function PartyPage({ kind, id }: { kind: PartyKind; id: string }) {
  const { t, money, day } = useI18n();
  const { can } = useSession();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<"pay" | "edit" | "remind" | null>(null);
  const view = useQuery({
    queryKey: [kind, id, page],
    queryFn: () => api<Page<Entry, { party: Party }>>("GET", `${kind}s/${id}?page=${page}`),
    placeholderData: (previous) => previous,
  });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const { party } = view.data.meta;
  const mayPay = can(kind === "customer" ? "collect_due" : "pay_suppliers");
  const owes = !isZero(party.balance) && !party.balance.startsWith("-");
  const given = kind === "customer" ? "debit" : "credit";
  const settled = kind === "customer" ? "credit" : "debit";

  return (
    <>
      <PageHead title={party.name}>
        {(kind === "supplier" || can("manage_customers")) && <Button onClick={() => setDialog("edit")}>{t("common.edit")}</Button>}
      </PageHead>
      <div className="flex flex-wrap items-end justify-between gap-5 px-4 pb-6 lg:px-8">
        <div>
          <Balance kind={kind} balance={party.balance} large />
          <p className="mt-1 text-ink-2">
            {party.phone && <a href={`tel:${party.phone}`} className="num underline underline-offset-2">{party.phone}</a>}
            {party.phone && party.address && ", "}{party.address}
          </p>
          {owes && party.due_date && <p className={isPast(party.due_date) ? "font-medium text-khata" : "text-ink-2"}>{t("customer.promised", { date: day(party.due_date) })}</p>}
          {party.last_reminded_at && <p className="text-ink-2">{t("customer.remind.last", { date: day(party.last_reminded_at) })}</p>}
          {party.credit_limit && <p className="text-ink-2">{t("customer.limit")}: {money(party.credit_limit)}</p>}
          {party.vat_number && <p className="num text-ink-2">BIN: {party.vat_number}</p>}
          {party.note && <p className="max-w-prose text-ink-2">{party.note}</p>}
        </div>
        <div className="flex gap-2 max-sm:w-full">
          {kind === "customer" && mayPay && owes && <Button className="text-lg max-sm:flex-1" onClick={() => setDialog("remind")}>{t("customer.remind")}</Button>}
          {mayPay && <Button look="primary" className="text-lg max-sm:flex-1" onClick={() => setDialog("pay")}>{t(kind === "customer" ? "customer.collect" : "supplier.pay")}</Button>}
        </div>
      </div>

      <div className="overflow-x-auto border-y border-line bg-sheet">
        <table className="khata-rule w-full [--rule-x:5.25rem] lg:[--rule-x:8rem]">
          <caption className="sr-only">{t("party.ledger")}</caption>
          <thead className="text-left text-sm text-ink-2">
            <tr className="border-b border-line">
              <th className="w-[5.25rem] py-2 pl-4 font-medium lg:w-32 lg:pl-8">{t("common.date")}</th>
              <th className="py-2 pl-4 font-medium">{t("party.ledger")}</th>
              <th className="px-3 py-2 text-right font-medium max-sm:hidden">{t(kind === "customer" ? "party.debit" : "supplier.debit")}</th>
              <th className="px-3 py-2 text-right font-medium max-sm:hidden">{t(kind === "customer" ? "party.credit" : "supplier.credit")}</th>
              <th className="py-2 pl-2 text-right font-medium sm:hidden">{t("common.amount")}</th>
              <th className="py-2 pr-4 pl-3 text-right font-medium lg:pr-8">{t("party.balance")}</th>
            </tr>
          </thead>
          <tbody>
            {view.data.data.length === 0 && <tr><td /><td colSpan={4} className="px-4 py-8 text-ink-2">{t("party.balance.clear")}</td></tr>}
            {view.data.data.map((entry) => (
              <tr key={entry.id} className="border-b border-line last:border-0">
                <td className="num py-3 pl-4 text-ink-2 lg:pl-8">{day(entry.occurred_at)}</td>
                <td className="py-3 pl-4">
                  {entry.document
                    ? <Link className="font-medium text-green underline underline-offset-2" href={`/${kind === "customer" ? "sales" : "purchases"}/view?id=${entry.document.id}`}>{t(`entry.${entry.type}` as StringKey)} <span className="whitespace-nowrap">{entry.document.number}</span></Link>
                    : <span className="font-medium">{t(`entry.${entry.type}` as StringKey)}</span>}
                  {entry.memo && <span className="block text-sm text-ink-2">{entry.memo}</span>}
                </td>
                <td className={clsx("num py-3 pl-2 text-right sm:hidden", !isZero(entry[settled]) && "text-green")}>{isZero(entry[settled]) ? money(entry[given]) : `−${money(entry[settled])}`}</td>
                <td className="num px-3 py-3 text-right max-sm:hidden">{!isZero(entry[given]) && money(entry[given])}</td>
                <td className="num px-3 py-3 text-right text-green max-sm:hidden">{!isZero(entry[settled]) && money(entry[settled])}</td>
                <td className="num py-3 pr-4 pl-3 text-right font-semibold lg:pr-8">{money(entry.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...view.data.meta} onChange={setPage} />
      {dialog === "pay" && <PaymentForm kind={kind} party={party} onClose={() => setDialog(null)} />}
      {dialog === "remind" && <Reminder party={party} onClose={() => setDialog(null)} />}
      {dialog === "edit" && <PartyForm kind={kind} party={party} onClose={() => setDialog(null)} />}
    </>
  );
}

const isPast = (date: string) => date <= dhakaDate();

/** Opens WhatsApp or SMS with the text ready. The shopkeeper presses send, so nothing here says it was sent. */
function Reminder({ party, onClose }: { party: Party; onClose: () => void }) {
  const { t, money, day } = useI18n();
  const { shop } = useSession();
  const [message, setMessage] = useState(() => t("customer.remind.text", {
    name: party.name, shop: shop.name, balance: money(party.balance), promise: party.due_date && isPast(party.due_date) ? t("customer.remind.promise", { date: day(party.due_date) }) : "",
  }));
  const log = useSave((channel: "whatsapp" | "sms") => api("POST", `customers/${party.id}/reminders`, { channel }));
  const toast = useToast();
  const details = useShopDetails();
  const send = useSave(() => api<{ data: { sms: "sent" | "unknown" } }>("POST", `customers/${party.id}/sms`), {
    onSuccess: ({ data }) => { toast(t(data.sms === "sent" ? "customer.remind.sent" : "customer.remind.unknown")); onClose(); },
  });
  const number = `88${party.phone}`;
  const link = (channel: "whatsapp" | "sms") => ({ onClick: () => { log.mutate(channel); onClose(); } });
  return (
    <Dialog title={t("customer.remind")} onClose={onClose}>
      {!party.phone ? <p>{t("customer.remind.no_phone")}</p> : (
        <div className="space-y-4">
          {details.data?.sms && (
            <div className="space-y-2 border-b border-line pb-5">
              <Button look="primary" className="w-full text-lg" busy={send.isPending} onClick={() => send.mutate()}>{t("customer.remind.now")}</Button>
              <p className="text-ink-2">{t("customer.remind.now.hint")}</p>
              <ErrorNote error={send.error} />
              <p className="pt-3 font-semibold">{t("customer.remind.or")}</p>
            </div>
          )}
          <p className="text-ink-2">{t("customer.remind.lead")}</p>
          <TextArea label={t("customer.remind.message")} value={message} onChange={setMessage} rows={5} />
          <div className="flex gap-2">
            <a className={buttonClass("primary", "flex-1")} href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" {...link("whatsapp")}>WhatsApp</a>
            <a className={buttonClass("plain", "flex-1")} href={`sms:+${number}?body=${encodeURIComponent(message)}`} {...link("sms")}>{t("customer.remind.sms")}</a>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Baki of a customer with instalments goes to the plan first, unless the shopkeeper chooses otherwise. */
export function PaymentForm({ kind, party, planId, onClose }: { kind: PartyKind; party: Pick<Party, "id" | "balance" | "due_date">; planId?: string; onClose: () => void }) {
  const { t, money } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [reference, setReference] = useState("");
  const [dueDate, setDueDate] = useState(party.due_date ?? "");
  const [chosen, setChosen] = useState<string | null>(planId ?? null);
  const plans = useQuery({ queryKey: ["instalments", party.id], enabled: kind === "customer", queryFn: () => api<Page<Plan>>("GET", `instalments?customer_id=${party.id}`).then((r) => r.data) });
  const plan = plans.data?.find((p) => p.sale_id === (chosen ?? plans.data[0]?.sale_id));
  const now = plan?.next ? fromPaisa(paisa(plan.next.amount) - paisa(plan.next.paid)) : null;
  const whole = plan ? plan.remaining : party.balance;
  const parsed = parseNumber(amount);
  const partial = kind === "customer" && !plan && !!parsed && !isZero(parsed) && paisa(parsed) < paisa(party.balance);
  const save = useSave((allowAdvance: boolean) => api<{ data: { balance: string } }>("POST", plan ? `instalments/${plan.sale_id}/payments` : `${kind}s/${party.id}/payments`, {
    client_id: clientId, amount: parsed, method, reference: reference || null, ...(!plan && { allow_advance: allowAdvance }), ...(partial && { due_date: dueDate || null }),
  }), { onSuccess: ({ data }) => { toast(t(kind === "customer" ? "customer.collected" : "supplier.paid", { balance: money(data.balance) })); onClose(); } });
  const over = save.error instanceof ApiError && save.error.code === "more_than_due" && !plan;

  return (
    <Dialog title={t(kind === "customer" ? "customer.collect" : "supplier.pay")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        {!!plans.data?.length && (
          <SelectField label={t("plan.for")} value={plan?.sale_id ?? ""} onChange={(v) => { setChosen(v); save.reset(); }}>
            {plans.data.map((p) => <option key={p.sale_id} value={p.sale_id}>{t("plan.option", { number: p.number, amount: money(p.remaining) })}</option>)}
            <option value="">{t("plan.general")}</option>
          </SelectField>
        )}
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <NumberField autoFocus label={t(kind === "customer" ? "customer.collect.amount" : "supplier.pay.amount")} value={amount} onChange={(v) => { setAmount(v); save.reset(); }} className="min-h-14 text-2xl font-semibold" />
          </div>
          {[...new Set([now, whole])].filter((v): v is string => !!v && !isZero(v) && !v.startsWith("-")).map((v) => <Button key={v} className="num min-h-14" onClick={() => { setAmount(v.replace(/\.00$/, "")); save.reset(); }}>{money(v)}</Button>)}
        </div>
        <Choice label={t("method.label")} value={method} options={methods} onChange={setMethod} />
        {method !== "cash" && <TextField optional label={t("common.reference")} value={reference} onChange={setReference} maxLength={60} />}
        {partial && <DateField label={t("customer.due_date")} value={dueDate} onChange={setDueDate} days={[7, 15, 30]} />}
        {over ? <p role="alert" className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("party.advance.confirm")}</p> : <ErrorNote error={save.error} />}
        {over
          ? <Button look="primary" className="w-full text-lg" busy={save.isPending} onClick={() => save.mutate(true)}>{t("party.advance.ok")}</Button>
          : <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!parsed || isZero(parsed) || (kind === "customer" && plans.isPending)}>{t("common.save")}</Button>}
      </form>
    </Dialog>
  );
}

export function PartyForm({ kind, party, name: initialName = "", onClose, onSaved }: {
  kind: PartyKind; party?: Party; name?: string; onClose: () => void; onSaved?: (party: Party) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState({
    name: party?.name ?? initialName, phone: party?.phone ?? "", address: party?.address ?? "", note: party?.note ?? "",
    credit_limit: party?.credit_limit?.replace(/\.00$/, "") ?? "", opening_balance: "", due_date: party?.due_date ?? "", vat_number: party?.vat_number ?? "", national_id: party?.national_id ?? "",
  });
  const vat = useShopDetails().data?.vat_rate != null;
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const send = () => api<{ data: Party }>(party ? "PATCH" : "POST", party ? `${kind}s/${party.id}` : `${kind}s`, {
    name: form.name.trim(), phone: form.phone.trim() || null, address: form.address.trim() || null, note: form.note.trim() || null,
    ...(kind === "customer" && { credit_limit: form.credit_limit ? parseNumber(form.credit_limit) : null, due_date: form.due_date || null }),
    ...(vat && { vat_number: form.vat_number.trim() || null, national_id: form.national_id.trim() || null }),
    ...(!party && { opening_balance: form.opening_balance ? parseNumber(form.opening_balance) : null }),
  });
  const save = useSave(async () => {
    try {
      return await send();
    } catch (error) {
      if (!isUnreachable(error) || !onSaved || party) throw error;
      // At the till the sale itself can carry a new customer, known by the mobile number.
      const phone = normalizePhone(form.phone);
      if (!phone || form.opening_balance || form.credit_limit) throw new ApiError(0, "offline_customer", "");
      return { data: draftCustomer({ name: form.name.trim(), phone }) };
    }
  }, { onSuccess: ({ data }) => { toast(t("common.saved")); onSaved?.(data); onClose(); } });
  const fieldError = useFieldError(save.error);
  const existing = save.error instanceof ApiError && save.error.code === "party_exists" ? save.error.details : null;
  const invalid = [form.credit_limit, form.opening_balance].some((v) => v !== "" && parseNumber(v) === null);

  return (
    <Dialog title={t(text(kind, party ? "edit" : "add"))} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <TextField autoFocus required label={t("common.name")} value={form.name} onChange={set("name")} maxLength={120} error={fieldError("name")} />
        <TextField optional type="tel" label={t("common.phone")} hint={t("auth.phone.hint")} value={form.phone} onChange={set("phone")} error={fieldError("phone")} />
        {!party && <NumberField optional label={t(text(kind, "opening"))} value={form.opening_balance} onChange={set("opening_balance")} error={fieldError("opening_balance")} />}
        {kind === "customer" && <NumberField optional label={t("customer.limit")} hint={t("customer.limit.hint")} value={form.credit_limit} onChange={set("credit_limit")} error={fieldError("credit_limit")} />}
        {kind === "customer" && <DateField label={t("customer.due_date")} value={form.due_date} onChange={set("due_date")} days={[7, 15, 30]} />}
        <TextField optional label={t("common.address")} value={form.address} onChange={set("address")} maxLength={255} />
        {vat && <TextField optional label={t("vat.number")} hint={t("mushak.party.hint")} value={form.vat_number} onChange={set("vat_number")} maxLength={20} />}
        {vat && <TextField optional label={t("mushak.national_id")} value={form.national_id} onChange={set("national_id")} maxLength={20} />}
        <TextField optional label={t("common.note")} value={form.note} onChange={set("note")} maxLength={1000} />
        <ErrorNote error={save.error} />
        {existing && <Link href={`/${kind}s/view?id=${existing.id}`} className="font-medium text-green underline">{t("party.open_existing", { name: existing.name })}</Link>}
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!form.name.trim() || invalid}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}
