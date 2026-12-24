"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n, type I18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa } from "@/lib/money";
import { newClientId, useSave, useSession } from "@/lib/session";
import { strings, type StringKey } from "@/lib/strings";
import { ScopeChoice, type Scope } from "./branches";
import { useToast } from "./providers";
import { Button, ErrorNote, Loading, LoadError, PageHead, TextArea } from "./ui";

type Source = { fact: string; from?: string; to?: string; days?: number; search?: string; branches?: string };
type Asked = { id: string; conversation_id: string; question: string; answer: string; created_at: string; sources: Source[] };
type State = { connected: boolean; enabled: boolean; asked: number; limit: number | null; facts: string[]; questions: Asked[] };

const month = () => ({ from: `${dhakaDate().slice(0, 7)}-01`, to: dhakaDate() });
const today = () => ({ from: dhakaDate(), to: dhakaDate() });
type Line = { name: string; detail?: string; value: string; strong?: boolean; bad?: boolean };
type Cell = Record<string, string | number | null>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each question reads its own kind of rows
type Ready = { key: string; fact: string; input: () => Record<string, string>; lines: (data: any, i18n: I18n) => Line[] };

const goods = (rows: Cell[], { quantity, unit }: I18n, more: (row: Cell) => string | undefined, value?: (row: Cell) => string): Line[] =>
  rows.map((row) => ({ name: String(row.name), detail: more(row), value: value ? value(row) : `${quantity(String(row.stock ?? row.quantity))} ${unit(String(row.unit))}` }));

/** Questions with one exact answer. They read the same records as the reports and need no AI. */
const READY: Ready[] = [
  { key: "profit_today", fact: "profit_and_sales", input: today, lines: profit },
  { key: "profit_month", fact: "profit_and_sales", input: month, lines: profit },
  { key: "to_buy", fact: "stock_running_out", input: () => ({ days: "7" }), lines: (data: Cell[], i) => goods(data, i, (row) => (row.days_left === null ? undefined : Number(row.days_left) <= 0 ? i.t("ask.out_now") : i.t("ask.days_left", { count: Number(row.days_left) }))) },
  { key: "best", fact: "top_products", input: month, lines: (data: Cell[], i) => goods(data, i, (row) => `${i.quantity(String(row.quantity))} ${i.unit(String(row.unit))}`, (row) => i.money(String(row.amount))) },
  { key: "owing", fact: "customers_owing", input: () => ({}), lines: (data: Cell[], i) => data.map((row) => ({ name: String(row.name), detail: row.promised ? i.t("ask.promised", { date: i.day(String(row.promised)) }) : row.last_paid ? i.t("ask.last_paid", { date: i.day(String(row.last_paid)) }) : undefined, value: i.money(String(row.owes)) })) },
  { key: "slow", fact: "slow_products", input: () => ({ days: "60" }), lines: (data: Cell[], i) => goods(data, i, (row) => `${i.quantity(String(row.stock))} ${i.unit(String(row.unit))}`, (row) => i.money(String(row.stock_value))) },
  { key: "expiring", fact: "expiring_goods", input: () => ({ days: "30" }), lines: (data: Cell[], i) => goods(data, i, (row) => i.fullDay(String(row.expires_on))) },
  { key: "suppliers", fact: "suppliers_owed", input: () => ({}), lines: (data: Cell[], i) => data.map((row) => ({ name: String(row.name), value: i.money(String(row.owed)) })) },
  { key: "staff", fact: "staff_sales", input: month, lines: (data: Cell[], i) => data.map((row) => ({ name: String(row.name), detail: i.t("home.sales_count", { count: Number(row.sales) }), value: i.money(String(row.total)) })) },
];

function profit(data: { summary: Record<string, string> }, { t, money }: I18n): Line[] {
  const { net_sales, cost_of_goods: cogs, gross_profit, net_profit } = data.summary;
  // Expenses and losses together: everything between the two profits.
  const expenses = fromPaisa(paisa(gross_profit) - paisa(net_profit));
  const loss = net_profit.startsWith("-");
  return [
    { name: t("home.sales"), value: money(net_sales) }, { name: t("home.cost"), value: money(isZero(cogs) ? cogs : `-${cogs}`) },
    { name: t("home.gross"), value: money(gross_profit), strong: true }, { name: t("home.expenses"), value: money(isZero(expenses) ? expenses : fromPaisa(-paisa(expenses))) },
    { name: t(loss ? "ask.loss" : "ask.profit"), value: money(loss ? net_profit.slice(1) : net_profit), strong: true, bad: loss },
  ];
}

export function AssistantView() {
  const { t } = useI18n();
  const { can } = useSession();
  const [open, setOpen] = useState<Ready | null>(null);
  const [scope, setScope] = useState<Scope>("here");
  const state = useQuery({ queryKey: ["assistant"], queryFn: () => api<{ data: State }>("GET", "assistant").then((r) => r.data) });
  if (state.error) return <LoadError error={state.error} retry={() => state.refetch()} />;
  if (!state.data) return <Loading />;
  const mine = READY.filter((question) => state.data.facts.includes(question.fact));
  return (
    <>
      <PageHead title={t("nav.assistant")}><ScopeChoice value={scope} onChange={setScope} /></PageHead>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {mine.map((question) => (
          <li key={question.key}>
            <h2><button type="button" aria-expanded={open === question} onClick={() => setOpen(open === question ? null : question)} className="flex min-h-13 w-full items-center justify-between gap-4 px-4 text-left text-lg font-medium hover:bg-sunk lg:px-8">
              {t(`ask.${question.key}` as StringKey)}<span aria-hidden className="text-2xl leading-none text-brand-ink">{open === question ? "−" : "+"}</span>
            </button></h2>
            {open === question && <Answer question={question} scope={scope} />}
          </li>
        ))}
      </ul>
      {state.data.connected && (state.data.enabled ? <Chat state={state.data} /> : can("manage_shop") && <SwitchOn />)}
    </>
  );
}

function Answer({ question, scope }: { question: Ready; scope: Scope }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [all, setAll] = useState(false);
  const input = new URLSearchParams({ ...question.input(), branches: scope }).toString();
  const answer = useQuery({ queryKey: ["assistant", question.fact, input], queryFn: () => api<{ data: { data: unknown } }>("GET", `assistant/facts/${question.fact}?${input}`).then((r) => r.data.data) });
  if (answer.error) return <div className="px-4 pb-4 lg:px-8"><ErrorNote error={answer.error} /></div>;
  if (!answer.data) return <p aria-busy="true" className="px-4 pb-4 text-ink-2 lg:px-8">{t("ask.reading")}</p>;
  const lines = question.lines(answer.data, i18n);
  const shown = all ? lines : lines.slice(0, 8);
  return (
    <div className="px-4 pb-5 lg:px-8">
      {lines.length === 0 ? <p className="text-ink-2">{t("ask.nothing")}</p> : (
        <dl className="max-w-xl divide-y divide-line border-y border-line">
          {shown.map((line, index) => (
            <div key={index} className={`flex items-baseline justify-between gap-4 py-2 ${line.strong ? "font-semibold" : ""} ${line.bad ? "text-khata" : ""}`}>
              <dt className="min-w-0">{line.name}{line.detail && <span className="block text-sm font-normal text-ink-2">{line.detail}</span>}</dt><dd className="num">{line.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {lines.length > shown.length && <button type="button" onClick={() => setAll(true)} className="min-h-10 font-medium text-brand-ink underline underline-offset-4">{t("ask.more", { count: lines.length - shown.length })}</button>}
    </div>
  );
}

/** The owner decides, knowing where the figures go. */
function SwitchOn() {
  const { t } = useI18n();
  const toast = useToast();
  const save = useSave(() => api("PATCH", "shop", { assistant_enabled: true }), { onSuccess: () => toast(t("common.saved")) });
  return (
    <section className="px-4 py-8 lg:px-8">
      <h2 className="text-xl font-semibold">{t("ask.own")}</h2>
      <p className="mt-1 mb-4 max-w-prose">{t("ask.on.lead")}</p>
      <ErrorNote error={save.error} />
      <Button look="primary" busy={save.isPending} onClick={() => save.mutate()}>{t("ask.on")}</Button>
    </section>
  );
}

function Chat({ state }: { state: State }) {
  const i18n = useI18n();
  const { t, day, fullDay } = i18n;
  const { can } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  // Follow-up questions keep their thread until the person starts afresh or leaves.
  const [conversation, setConversation] = useState(newClientId);
  const [question, setQuestion] = useState("");
  const ask = useSave((text: string) => api("POST", "assistant", { conversation_id: conversation, question: text }, { timeout: 120_000 }), { onSuccess: () => { setQuestion(""); client.invalidateQueries({ queryKey: ["assistant"] }); } });
  const off = useSave(() => api("PATCH", "shop", { assistant_enabled: false }), { onSuccess: () => toast(t("common.saved")) });
  const now = state.questions.filter((q) => q.conversation_id === conversation).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const before = state.questions.filter((q) => q.conversation_id !== conversation);
  const source = (s: Source) => {
    const key = `fact.${s.fact}` as StringKey;
    const when = s.from && s.to ? (s.from === s.to ? fullDay(s.from) : `${fullDay(s.from)} – ${fullDay(s.to)}`) : s.days ? t("ask.days", { count: s.days }) : s.search;
    return `${key in strings ? t(key) : s.fact}${when ? ` (${when})` : ""}`;
  };
  const block = (q: Asked) => (
    <article key={q.id} className="border-t border-line px-4 py-4 lg:px-8">
      <h3 className="font-semibold">{q.question}</h3>
      <p className="mt-1 max-w-prose whitespace-pre-line">{q.answer}</p>
      <p className="mt-2 text-sm text-ink-2">{day(q.created_at)}{q.sources.length > 0 && `. ${t("ask.from")} ${q.sources.map(source).join(", ")}`}</p>
    </article>
  );
  return (
    <section className="py-8">
      <div className="px-4 pb-4 lg:px-8">
        <h2 className="mb-3 text-xl font-semibold">{t("ask.own")}</h2>
        <form className="max-w-xl space-y-3" onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask.mutate(question.trim()); }}>
          <TextArea rows={2} label={t(now.length ? "ask.follow" : "ask.type")} placeholder={t("ask.example")} value={question} onChange={(v) => { setQuestion(v.slice(0, 500)); ask.reset(); }} />
          <ErrorNote error={ask.error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" look="primary" busy={ask.isPending} disabled={!question.trim()}>{t("ask.send")}</Button>
            {now.length > 0 && <Button onClick={() => setConversation(newClientId())}>{t("ask.new")}</Button>}
            {state.limit !== null && <span className="text-ink-2">{t("ask.used", { asked: state.asked, limit: state.limit })}</span>}
          </div>
          {ask.isPending && <p role="status" className="text-ink-2">{t("ask.thinking")}</p>}
        </form>
      </div>
      <div aria-live="polite" className="bg-sheet">{now.map(block)}</div>
      {before.length > 0 && <details className="mt-4 border-y border-line bg-sheet"><summary className="min-h-12 px-4 py-3 font-medium lg:px-8">{t("ask.before")}</summary>{before.map(block)}</details>}
      <p className="max-w-prose px-4 pt-5 text-sm text-ink-2 lg:px-8">{t("ask.note")} {can("manage_shop") && <button type="button" className="font-medium text-brand-ink underline underline-offset-4" disabled={off.isPending} onClick={() => off.mutate()}>{t("ask.off")}</button>}</p>
    </section>
  );
}
