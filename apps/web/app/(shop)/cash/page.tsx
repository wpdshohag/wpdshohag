"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useOtherBranches } from "@/components/branches";
import { useToast } from "@/components/providers";
import { Destination } from "@/components/transfers";
import { Button, Choice, Dialog, ErrorNote, Loading, LoadError, NumberField, PageHead, TextField, useMethodOptions } from "@/components/ui";
import { api, ApiError, type Method } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, parseNumber } from "@/lib/money";
import { newClientId, useSave, useShopDetails } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";

type Row = { id: string; type: string; memo: string | null; occurred_at: string; user_name: string; sale_id: string | null; number: string | null; category: string | null; party: string | null; received: string; paid: string };
type Book = {
  date: string; today: string; balance: string; opening: string; received: string; paid: string; closing: string; rows: Row[];
  counts: { id: string; expected: string; counted: string; difference: string; note: string | null; occurred_at: string; user: string }[];
};

/** One page of a cash khata: the opening amount, every movement, the closing amount and the count. */
export default function CashPage() {
  const { t, money, time, longDay } = useI18n();
  const methods = useMethodOptions();
  const [date, setDate] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [dialog, setDialog] = useState<"count" | "move" | null>(null);
  const book = useQuery({ queryKey: ["cashbook", date, method], queryFn: () => api<{ data: Book }>("GET", `cashbook?${new URLSearchParams({ ...(date && { date }), method })}`).then((r) => r.data), placeholderData: (previous) => previous });
  if (book.error) return <LoadError error={book.error} retry={() => book.refetch()} />;
  if (!book.data) return <Loading />;
  const data = book.data;
  const label = (row: Row) => {
    const key = `entry.${row.type}` as StringKey;
    const name = key in strings ? t(key) : row.type;
    return row.category && `expense.${row.category}` in strings ? `${name}: ${t(`expense.${row.category}` as StringKey)}` : name;
  };
  const cell = "num px-3 py-3 text-right";

  return (
    <>
      <PageHead title={t("nav.cash")}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog("move")}>{t("cash.move")}</Button>
          <Button look="primary" onClick={() => setDialog("count")}>{t("cash.count")}</Button>
        </div>
      </PageHead>
      <div className="flex flex-wrap items-end gap-4 px-4 pb-5 lg:px-8">
        <Choice hideLabel label={t("cash.where")} value={method} options={methods} onChange={setMethod} />
        <div className="w-44"><TextField type="date" label={t("common.date")} value={date || data.date} max={data.today} onChange={setDate} /></div>
      </div>
      {method === "cash" && data.counts.map((count) => (
        <p key={count.id} className={clsx("border-t border-line px-4 py-2.5 lg:px-8", isZero(count.difference) ? "bg-green-soft text-green-deep" : "bg-khata-soft text-khata")}>
          <span className="font-medium">{t("cash.counted", { user: count.user, counted: money(count.counted) })}, {time(count.occurred_at)}{t("sentence.end")} </span><Difference value={count.difference} />{count.note && ` (${count.note})`}
        </p>
      ))}
      <div className="overflow-x-auto border-y border-line bg-sheet">
        <table className="w-full">
          <caption className="sr-only">{longDay(data.date)}</caption>
          <thead className="border-b border-line text-sm text-ink-2">
            <tr><th className="py-2 pl-4 text-left font-medium lg:pl-8">{t("cash.what")}</th><th className="px-3 py-2 text-right font-medium">{t("cash.received")}</th><th className="py-2 pr-4 pl-3 text-right font-medium lg:pr-8">{t("cash.paid")}</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr className="font-medium"><td className="py-3 pl-4 lg:pl-8">{t("cash.opening")}</td><td className={cell}>{money(data.opening)}</td><td /></tr>
            {[...data.rows].reverse().map((row) => (
              <tr key={row.id}>
                <td className="py-2.5 pl-4 lg:pl-8">
                  {row.sale_id ? <Link className="font-medium text-brand-ink underline underline-offset-2" href={`/sales/view?id=${row.sale_id}`}>{label(row)} {row.number}</Link> : <span className="font-medium">{label(row)}</span>}
                  <span className="block text-sm text-ink-2">{[time(row.occurred_at), row.party, row.memo, row.user_name].filter(Boolean).join(", ")}</span>
                </td>
                <td className={clsx(cell, "text-green")}>{!isZero(row.received) && money(row.received)}</td>
                <td className={clsx(cell, "pr-4 lg:pr-8")}>{!isZero(row.paid) && money(row.paid)}</td>
              </tr>
            ))}
            {data.rows.length === 0 && <tr><td colSpan={3} className="px-4 py-6 text-ink-2 lg:px-8">{t("cash.empty")}</td></tr>}
          </tbody>
          <tfoot className="border-t border-line-strong">
            <tr className="font-medium"><td className="py-2.5 pl-4 lg:pl-8">{t("common.total")}</td><td className={cell}>{money(data.received)}</td><td className={clsx(cell, "pr-4 lg:pr-8")}>{money(data.paid)}</td></tr>
            <tr className="border-t-4 border-double border-ink-2 text-lg font-bold"><td className="py-3 pl-4 lg:pl-8">{t(data.date === data.today ? "cash.now" : "cash.closing")}</td><td className={clsx(cell, "text-2xl")}>{money(data.closing)}</td><td /></tr>
          </tfoot>
        </table>
      </div>
      {dialog === "count" && <CountForm balance={data.balance} onClose={() => setDialog(null)} />}
      {dialog === "move" && <MoveForm onClose={() => setDialog(null)} />}
    </>
  );
}

function Difference({ value }: { value: string }) {
  const { t, money } = useI18n();
  return <>{isZero(value) ? t("cash.count.match") : t(value.startsWith("-") ? "cash.count.short" : "cash.count.over", { amount: money(value.replace("-", "")) })}</>;
}

function CountForm({ balance, onClose }: { balance: string; onClose: () => void }) {
  const { t, money } = useI18n();
  const toast = useToast();
  const [clientId] = useState(newClientId);
  const [expected, setExpected] = useState(balance);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const parsed = parseNumber(counted);
  const difference = parsed === null ? null : fromPaisa(paisa(parsed) - paisa(expected));
  const save = useSave(() => api("POST", "cashbook/counts", { client_id: clientId, expected, counted: parsed, note: note.trim() || null }), {
    onSuccess: () => { toast(t("common.saved")); onClose(); },
    onError: (error) => { if (error instanceof ApiError && error.code === "cash_changed") setExpected(error.details.balance); },
  });
  return (
    <Dialog title={t("cash.count")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-lg">{t("cash.count.lead", { balance: money(expected) })}</p>
        <NumberField autoFocus label={t("cash.count.actual")} value={counted} onChange={(v) => { setCounted(v); save.reset(); }} className="min-h-14 text-2xl font-semibold" />
        {difference !== null && <p className={clsx("rounded-md px-4 py-3 text-lg font-semibold", isZero(difference) ? "bg-green-soft text-green-deep" : "bg-khata-soft text-khata")}><Difference value={difference} /></p>}
        {difference !== null && !isZero(difference) && <TextField optional label={t("cash.count.note")} hint={t("cash.count.hint")} value={note} onChange={setNote} maxLength={255} />}
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!parsed}>{t("cash.count.save")}</Button>
      </form>
    </Dialog>
  );
}

type Kind = "vat_paid" | "owner_out" | "owner_in" | "transfer" | "to_branch";
function MoveForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [kind, setKind] = useState<Kind>("owner_out");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState<Method>("cash");
  const [to, setTo] = useState<Method>("bank");
  const [note, setNote] = useState("");
  const [branch, setBranch] = useState("");
  const vat = useShopDetails().data?.vat_rate;
  const several = useOtherBranches().length > 0;
  const sends = kind === "to_branch";
  const parsed = parseNumber(amount);
  const save = useSave(() => api("POST", "cashbook/moves", { client_id: clientId, kind, amount: parsed, method: sends ? "cash" : from, to_method: kind === "transfer" ? to : null, ...(sends && { to_branch_id: branch }), note: note.trim() || null }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={t("cash.move")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Choice label={t("cash.kind")} value={kind} onChange={setKind} options={(["owner_out", "owner_in", "transfer", ...(several ? ["to_branch" as const] : []), ...(vat ? ["vat_paid" as const] : [])] as const).map((value) => ({ value, label: t(`cash.${value}`) }))} />
        <NumberField autoFocus label={t("common.amount")} value={amount} onChange={setAmount} className="min-h-14 text-2xl font-semibold" />
        {sends ? <Destination value={branch} onChange={setBranch} /> : <Choice label={t(kind === "owner_in" ? "cash.where" : "cash.from")} value={from} options={methods} onChange={(m) => { setFrom(m); if (m === to) setTo(m === "cash" ? "bank" : "cash"); }} />}
        {kind === "transfer" && <Choice label={t("cash.to")} value={to} options={methods.filter((m) => m.value !== from)} onChange={setTo} />}
        <TextField optional label={t("common.note")} hint={sends ? undefined : t("cash.move.hint")} value={note} onChange={setNote} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!parsed || isZero(parsed) || (sends && !branch)}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}
