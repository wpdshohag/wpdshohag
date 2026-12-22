"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { Button, Choice, Dialog, Empty, ErrorNote, Loading, LoadError, NumberField, PageHead, Pager, ReasonDialog, Tag, TextField, useMethodOptions } from "@/components/ui";
import { api, type Method, type Page } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero, parseNumber } from "@/lib/money";
import { newClientId, useSave } from "@/lib/session";
import type { StringKey } from "@/lib/strings";

const CATEGORIES = ["rent", "electricity", "salary", "transport", "food", "repair", "other"] as const;
type Category = (typeof CATEGORIES)[number];
type Expense = { id: string; number: string; category: Category; amount: string; method: Method; note: string | null; status: string; occurred_at: string; user: string };

export default function ExpensesPage() {
  const { t, money, day } = useI18n();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<Expense | null>(null);
  const list = useQuery({ queryKey: ["expenses", page], queryFn: () => api<Page<Expense>>("GET", `expenses?page=${page}`), placeholderData: (previous) => previous });
  const reverse = useSave((reason: string) => api("POST", `expenses/${cancelling!.id}/reverse`, { reason }), { onSuccess: () => { setCancelling(null); toast(t("common.saved")); } });
  const add = <Button look="primary" onClick={() => setAdding(true)}>{t("expense.add")}</Button>;

  return (
    <>
      <PageHead title={t("nav.expenses")}>{!!list.data?.data.length && add}</PageHead>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.meta.total === 0 ? <Empty title={t("expense.empty")} hint={t("expense.empty.hint")}>{add}</Empty> : (
        <>
          <ul className="divide-y divide-line border-y border-line bg-sheet">
            {list.data.data.map((expense) => (
              <li key={expense.id} className="flex min-h-16 items-center gap-4 px-4 py-2 lg:px-8">
                <span className="min-w-0 flex-1">
                  <span className="block text-lg leading-snug font-medium">{t(`expense.${expense.category}` as StringKey)}</span>
                  <span className="text-sm text-ink-2"><span className="num">{day(expense.occurred_at)}</span>, {t(`method.${expense.method}` as StringKey)}{expense.note && `, ${expense.note}`}</span>
                </span>
                {expense.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag>
                  : <button type="button" className="min-h-11 px-1 text-ink-2 underline underline-offset-4 hover:text-khata" onClick={() => { reverse.reset(); setCancelling(expense); }}>{t("common.cancel")}</button>}
                <span className={clsx("num w-24 text-right text-lg font-semibold", expense.status === "reversed" && "text-ink-3 line-through")}>{money(expense.amount)}</span>
              </li>
            ))}
          </ul>
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
      {adding && <ExpenseForm onClose={() => setAdding(false)} />}
      {cancelling && <ReasonDialog title={t("expense.reverse")} body={t("expense.reverse.body")} label={t("common.reason")} action={t("expense.reverse")} busy={reverse.isPending} error={reverse.error}
        onClose={() => setCancelling(null)} onConfirm={(reason) => reverse.mutate(reason)} />}
    </>
  );
}

function ExpenseForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<Category>("rent");
  const [method, setMethod] = useState<Method>("cash");
  const [note, setNote] = useState("");
  const parsed = parseNumber(amount);
  const save = useSave(() => api("POST", "expenses", { client_id: clientId, amount: parsed, category, method, note: note.trim() || null }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={t("expense.add")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <NumberField autoFocus label={t("common.amount")} value={amount} onChange={setAmount} className="min-h-14 text-2xl font-semibold" />
        <Choice label={t("expense.category")} value={category} onChange={setCategory} options={CATEGORIES.map((value) => ({ value, label: t(`expense.${value}` as StringKey) }))} />
        <Choice label={t("method.label")} value={method} onChange={setMethod} options={methods} />
        <TextField optional label={t("common.note")} value={note} onChange={setNote} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!parsed || isZero(parsed)}>{t("common.save")}</Button>
      </form>
    </Dialog>
  );
}
