"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, ApiError, type Branch, type Method, type Page } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, parseNumber } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { newClientId, useSave, useSession } from "@/lib/session";
import { useToast } from "./providers";
import { Button, Choice, Dialog, Empty, ErrorNote, inputClass, Loading, LoadError, NumberField, PageHead, Pager, ReasonDialog, SelectField, Tag, TextField, useFieldError, useMethodOptions } from "./ui";

type Worker = { id: string; name: string; phone: string | null; job: string | null; monthly_salary: string; is_active: boolean; joined_on: string | null; branch: Branch | null; balance: string };
type Row = Worker & { salary_written: string | null };
type Kind = "salary" | "bonus" | "deduction" | "payment";
type Entry = { id: string; number: string; kind: Kind; amount: string; method: Method | null; note: string | null; status: "posted" | "reversed"; occurred_at: string; month: string | null; user: string };
const plain = (amount: string) => amount.replace(/\.00$/, "");
/** The twelve months up to this one, newest first, as "2026-12". */
const lastMonths = (from: string) => Array.from({ length: 12 }, (_, back) => { const [year, month] = from.split("-").map(Number); return new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7); });

function Owed({ balance, large }: { balance: string; large?: boolean }) {
  const { t, money } = useI18n();
  const advance = balance.startsWith("-");
  return (
    <span className="block text-right">
      <span className={clsx("num block font-semibold", large ? "text-4xl font-bold" : "text-lg", isZero(balance) ? "text-ink-2" : advance ? "text-green" : "text-khata")}>{money(balance.replace("-", ""))}</span>
      <span className="text-sm text-ink-2">{t(isZero(balance) ? "pay.settled" : advance ? "pay.advance" : "pay.owed")}</span>
    </span>
  );
}

export function Payroll() {
  const { t, money, month: monthName } = useI18n();
  const [chosen, setChosen] = useState("");
  const [dialog, setDialog] = useState<"add" | "run" | null>(null);
  const list = useQuery({ queryKey: ["payroll", chosen], placeholderData: (previous) => previous, queryFn: () => api<{ data: Row[]; meta: { month: string; this_month: string } }>("GET", `payroll${chosen && `?month=${chosen}`}`) });
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  const { data: workers, meta } = list.data;
  const open = workers.filter((w) => w.is_active && w.salary_written === null && !isZero(w.monthly_salary));
  const owed = workers.reduce((sum, w) => sum + (w.balance.startsWith("-") ? 0n : paisa(w.balance)), 0n);
  const add = <Button look={workers.length ? "plain" : "primary"} onClick={() => setDialog("add")}>{t("pay.add")}</Button>;
  return (
    <>
      <PageHead title={t("nav.payroll")}>{workers.length > 0 && add}</PageHead>
      {workers.length === 0 ? <Empty title={t("pay.empty")} hint={t("pay.empty.hint")}>{add}</Empty> : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4 px-4 pb-5 lg:px-8">
            <div className="w-52"><SelectField label={t("pay.month")} value={meta.month} onChange={setChosen}>{lastMonths(meta.this_month).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</SelectField></div>
            {open.length > 0 ? <Button look="primary" onClick={() => setDialog("run")}>{t("pay.run")}</Button> : <p className="flex min-h-11 items-center font-medium text-green-deep">{t("pay.run.done", { month: monthName(meta.month) })}</p>}
          </div>
          <ul className="divide-y divide-line border-y border-line bg-sheet">
            {workers.map((worker) => (
              <li key={worker.id}>
                <Link href={`/payroll/view?id=${worker.id}`} className={clsx("flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8", !worker.is_active && "text-ink-3")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg leading-snug font-medium">{worker.name}</span>
                    <span className="num block truncate text-sm text-ink-2">{[worker.job, worker.branch?.name, t("pay.a_month", { amount: money(worker.monthly_salary) })].filter(Boolean).join(", ")}</span>
                  </span>
                  {!worker.is_active ? <Tag>{t("pay.left")}</Tag> : worker.salary_written !== null && <Tag tone="green">{t("pay.written")}</Tag>}
                  <Owed balance={worker.balance} />
                  <ChevronRight size={18} className="shrink-0 text-ink-3 max-sm:hidden" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <p className="flex justify-between px-4 py-3 text-lg font-semibold lg:px-8"><span>{t("pay.total_owed")}</span><span className="num">{money(fromPaisa(owed))}</span></p>
        </>
      )}
      {dialog === "add" && <WorkerForm onClose={() => setDialog(null)} />}
      {dialog === "run" && <RunForm month={meta.month} workers={open} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Writes one month's salary for everyone at once. It becomes owed, and is paid person by person. */
function RunForm({ month, workers, onClose }: { month: string; workers: Row[]; onClose: () => void }) {
  const { t, money, month: monthName } = useI18n();
  const toast = useToast();
  const [people, setPeople] = useState(() => workers.map((w) => ({ client_id: newClientId(), worker_id: w.id, name: w.name, amount: plain(w.monthly_salary), on: true })));
  const change = (id: string, patch: object) => setPeople((all) => all.map((p) => (p.worker_id === id ? { ...p, ...patch } : p)));
  const chosen = people.filter((p) => p.on);
  const good = (amount: string) => { const value = parseNumber(amount); return !!value && !isZero(value); };
  const total = chosen.reduce((sum, p) => sum + paisa(parseNumber(p.amount) ?? "0"), 0n);
  const save = useSave(() => api("POST", "payroll/run", { month, people: chosen.map((p) => ({ client_id: p.client_id, worker_id: p.worker_id, amount: parseNumber(p.amount) })) }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  return (
    <Dialog title={t("pay.run.title", { month: monthName(month) })} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-ink-2">{t("pay.run.lead")}</p>
        <ul className="divide-y divide-line border-y border-line">
          {people.map((person) => (
            <li key={person.worker_id} className="flex items-center gap-3 py-2">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-green" checked={person.on} onChange={(e) => change(person.worker_id, { on: e.target.checked })} /><span className="truncate font-medium">{person.name}</span></label>
              <div className="w-28"><input inputMode="decimal" aria-label={`${t("pay.salary")}: ${person.name}`} disabled={!person.on} aria-invalid={person.on && !good(person.amount)} className={clsx(inputClass, "num text-right disabled:opacity-50")} value={person.amount} onChange={(e) => change(person.worker_id, { amount: e.target.value })} /></div>
            </li>
          ))}
        </ul>
        <p className="flex items-baseline justify-between"><span className="text-lg font-semibold">{t("common.total")}</span><strong className="num text-3xl font-bold">{money(fromPaisa(total))}</strong></p>
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={chosen.length === 0 || !chosen.every((p) => good(p.amount))}>{t("pay.run.save")}</Button>
      </form>
    </Dialog>
  );
}

function WorkerForm({ worker, onClose }: { worker?: Worker; onClose: () => void }) {
  const { t } = useI18n();
  const { shop, branch, branches } = useSession();
  const toast = useToast();
  const [form, setForm] = useState({ name: worker?.name ?? "", phone: worker?.phone ?? "", job: worker?.job ?? "", salary: worker ? plain(worker.monthly_salary) : "", joined: worker?.joined_on ?? "", branch: (worker ? worker.branch?.id : branch?.id) ?? "" });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const salary = parseNumber(form.salary);
  const save = useSave((change: object) => api(worker ? "PATCH" : "POST", worker ? `payroll/workers/${worker.id}` : "payroll/workers", change), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const error = useFieldError(save.error);
  const place = branches.length > 0 ? form.branch || null : worker?.branch?.id ?? shop.branches?.[0]?.id ?? null;
  return (
    <Dialog title={worker?.name ?? t("pay.add")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ name: form.name.trim(), phone: form.phone.trim() || null, job: form.job.trim() || null, monthly_salary: salary, joined_on: form.joined || null, branch_id: place }); }}>
        <TextField autoFocus required label={t("common.name")} value={form.name} onChange={set("name")} maxLength={120} error={error("name")} />
        <NumberField required label={t("pay.monthly")} value={form.salary} onChange={set("salary")} error={error("monthly_salary")} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField optional label={t("pay.job")} placeholder={t("pay.job.example")} value={form.job} onChange={set("job")} maxLength={80} />
          <TextField optional type="tel" label={t("common.phone")} value={form.phone} onChange={set("phone")} error={form.phone !== "" && !normalizePhone(form.phone) ? t("error.field") : undefined} />
        </div>
        <TextField optional type="date" label={t("pay.joined")} max={dhakaDate(60)} value={form.joined} onChange={set("joined")} />
        {branches.length > 0 && <SelectField label={t("pay.branch")} value={form.branch} onChange={set("branch")}><option value="">{t("branch.all")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField>}
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full" busy={save.isPending} disabled={!form.name.trim() || !salary}>{t("common.save")}</Button>
      </form>
      {worker && (
        <div className="mt-5 border-t border-line pt-4">
          <Button disabled={save.isPending} onClick={() => save.mutate({ is_active: !worker.is_active })}>{t(worker.is_active ? "pay.leave" : "pay.return")}</Button>
          {worker.is_active && <p className="mt-2 text-sm text-ink-2">{t("pay.leave.hint")}</p>}
        </div>
      )}
    </Dialog>
  );
}

export function WorkerView() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, day, month: monthName } = useI18n();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<"pay" | "other" | "edit" | null>(null);
  const [undoing, setUndoing] = useState<Entry | null>(null);
  const view = useQuery({ queryKey: ["payroll", "worker", id, page], placeholderData: (previous) => previous, queryFn: () => api<Page<Entry, { worker: Worker }>>("GET", `payroll/workers/${id}?page=${page}`) });
  const undo = useSave((reason: string) => api("POST", `payroll/entries/${undoing!.id}/reverse`, { reason }), { onSuccess: () => { toast(t("common.saved")); setUndoing(null); } });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const { worker } = view.data.meta;
  const takes = (kind: Kind) => kind === "payment" || kind === "deduction";
  return (
    <>
      <PageHead title={worker.name}><Button onClick={() => setDialog("edit")}>{t("common.edit")}</Button></PageHead>
      <div className="flex flex-wrap items-end justify-between gap-5 px-4 pb-6 lg:px-8">
        <div>
          <div className="w-fit [&>span]:text-left"><Owed balance={worker.balance} large /></div>
          <p className="mt-2 text-ink-2">{[worker.job, worker.branch?.name, t("pay.a_month", { amount: money(worker.monthly_salary) })].filter(Boolean).join(", ")}</p>
          {worker.phone && <a className="num font-medium text-green underline underline-offset-4" href={`tel:${worker.phone}`}>{worker.phone}</a>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog("other")}>{t("pay.other")}</Button>
          <Button look="primary" onClick={() => setDialog("pay")}>{t("pay.pay")}</Button>
        </div>
      </div>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {view.data.data.length === 0 && <li className="px-4 py-6 text-ink-2 lg:px-8">{t("pay.none")}</li>}
        {view.data.data.map((entry) => {
          const gone = entry.status === "reversed";
          return (
            <li key={entry.id} className="flex items-center gap-3 px-4 py-2.5 lg:px-8">
              <span className={clsx("min-w-0 flex-1", gone && "text-ink-3")}>
                <span className={clsx("block text-lg leading-snug font-medium", gone && "line-through")}>{t(`pay.${entry.kind}`)}{entry.month && `, ${monthName(entry.month)}`}</span>
                <span className="num block text-sm whitespace-normal">{[day(entry.occurred_at), entry.method && t(`method.${entry.method}`), entry.note, entry.user].filter(Boolean).join(", ")}</span>
              </span>
              <span className={clsx("num text-lg font-semibold", gone ? "text-ink-3 line-through" : takes(entry.kind) && "text-green")}>{takes(entry.kind) && "−"}{money(entry.amount)}</span>
              {gone ? <Tag>{t("quote.cancelled")}</Tag> : <Button look="quiet" className="px-2 text-khata" aria-label={`${t("common.cancel_entry")}: ${entry.number}`} onClick={() => setUndoing(entry)}>{t("common.cancel_entry")}</Button>}
            </li>
          );
        })}
      </ul>
      <Pager {...view.data.meta} onChange={setPage} />
      {dialog === "edit" && <WorkerForm worker={worker} onClose={() => setDialog(null)} />}
      {(dialog === "pay" || dialog === "other") && <EntryForm worker={worker} pays={dialog === "pay"} onClose={() => setDialog(null)} />}
      {undoing && <ReasonDialog title={`${t(`pay.${undoing.kind}`)}, ${money(undoing.amount)}`} body={t("pay.undo.body")} label={t("sales.reverse.reason")} action={t("common.cancel_entry")} busy={undo.isPending} error={undo.error} onClose={() => setUndoing(null)} onConfirm={(reason) => undo.mutate(reason)} />}
    </>
  );
}

/** Pays a person, or writes a salary, a bonus or a cut. Paying ahead of the wages has to be said out loud. */
function EntryForm({ worker, pays, onClose }: { worker: Worker; pays: boolean; onClose: () => void }) {
  const { t, money, month: monthName } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const months = lastMonths(dhakaDate().slice(0, 7));
  const [clientId, setClientId] = useState(newClientId);
  const [kind, setKind] = useState<Kind>(pays ? "payment" : "bonus");
  const [month, setMonth] = useState(months[0]);
  const owed = worker.balance.startsWith("-") || isZero(worker.balance) ? "" : plain(worker.balance);
  const [amount, setAmount] = useState(pays ? owed : "");
  const [method, setMethod] = useState<Method>("cash");
  const [note, setNote] = useState("");
  const parsed = parseNumber(amount);
  const save = useSave((advance: boolean) => api("POST", `payroll/workers/${worker.id}/entries`, {
    client_id: clientId, kind, amount: parsed, note: note.trim() || null, ...(pays && { method, allow_advance: advance }), ...(kind === "salary" && { month }),
  }), { onSuccess: () => { toast(t("common.saved")); onClose(); } });
  const ahead = save.error instanceof ApiError && save.error.code === "more_than_earned" ? save.error.details.owed : null;
  const change = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); if (save.error) { save.reset(); setClientId(newClientId()); } };
  return (
    <Dialog title={`${t(pays ? "pay.pay" : "pay.other")}: ${worker.name}`} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(ahead !== null); }}>
        {!pays && <Choice label={t("pay.kind")} value={kind} onChange={(next) => { change(setKind)(next); if (next === "salary" && !amount) setAmount(plain(worker.monthly_salary)); }} options={(["bonus", "deduction", "salary"] as const).map((value) => ({ value, label: t(`pay.${value}`) }))} />}
        {kind === "salary" && <SelectField label={t("pay.month")} value={month} onChange={change(setMonth)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</SelectField>}
        <NumberField autoFocus label={t("common.amount")} hint={pays && owed ? t("pay.owed.hint", { amount: money(worker.balance) }) : undefined} value={amount} onChange={change(setAmount)} className="min-h-14 text-2xl font-semibold" />
        {pays && <Choice label={t("method.label")} value={method} options={methods} onChange={change(setMethod)} />}
        <TextField optional label={t("common.note")} value={note} onChange={change(setNote)} maxLength={255} />
        {ahead !== null ? <p role="alert" className="rounded-md bg-amber-soft px-3 py-2 font-medium text-amber">{t("pay.ahead", { owed: money(ahead.startsWith("-") ? "0" : ahead) })}</p> : <ErrorNote error={save.error} />}
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!parsed || isZero(parsed)}>{t(ahead !== null ? "pay.ahead.yes" : pays ? "pay.pay" : "common.save")}</Button>
      </form>
    </Dialog>
  );
}
