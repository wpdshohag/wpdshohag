"use client";

import clsx from "clsx";
import { Minus } from "lucide-react";
import { useState } from "react";
import { Wordmark } from "@/components/logo";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, lineTotal } from "@/lib/money";
import { fill, type Copy } from "./copy";

const products = [
  { id: "rice", unit: "kg", price: "76", cost: "70.50", stock: 80 },
  { id: "egg", unit: "pc", price: "12", cost: "10.50", stock: 246 },
  { id: "oil", unit: "pc", price: "190", cost: "178", stock: 24 },
  { id: "dal", unit: "kg", price: "130", cost: "118", stock: 41 },
  { id: "sugar", unit: "kg", price: "120", cost: "112", stock: 35 },
  { id: "bread", unit: "pc", price: "55", cost: "48", stock: 9 },
] as const;
type Id = (typeof products)[number]["id"];
type Bill = Partial<Record<Id, number>>;
type Entry = { id: number; credit: boolean; amount: string };
type Books = { cash: bigint; due: bigint; profit: bigint; sold: Bill; entries: Entry[]; last: "cash" | "credit" | null };

const start: Books = { cash: 728000n, due: 65000n, profit: 61000n, sold: {}, entries: [], last: null };
const sum = (bill: Bill, field: "price" | "cost") => products.reduce((total, p) => total + lineTotal(p[field], String(bill[p.id] ?? 0)), 0n);

/** An open khata. The left page is a till that works, and the right page is written by each sale. Nothing is sent or kept. */
export function Khata({ c }: { c: Copy["till"] }) {
  const { money, count } = useI18n();
  const [bill, setBill] = useState<Bill>({ rice: 2, egg: 4 });
  const [books, setBooks] = useState(start);
  const total = sum(bill, "price");
  const lines = products.filter((p) => bill[p.id]);
  const change = (id: Id, by: number) => setBill((now) => ({ ...now, [id]: Math.max(0, (now[id] ?? 0) + by) }));

  const sell = (credit: boolean) => {
    setBooks((now) => ({
      cash: credit ? now.cash : now.cash + total,
      due: credit ? now.due + total : now.due,
      profit: now.profit + total - sum(bill, "cost"),
      sold: Object.fromEntries(products.map((p) => [p.id, (now.sold[p.id] ?? 0) + (bill[p.id] ?? 0)])),
      entries: [...now.entries, { id: now.entries.length + 1, credit, amount: fromPaisa(total) }].slice(-3),
      last: credit ? "credit" : "cash",
    }));
    setBill({});
  };

  const figure = (label: string, value: bigint, fresh: boolean, tone?: string) => (
    <div className="flex items-baseline justify-between gap-3 border-t border-line px-5 py-2.5 sm:px-7">
      <dt className="text-ink-2">{label}</dt>
      <dd key={String(value)} className={clsx("num text-xl font-bold", tone, fresh && "ink-in")}>{money(fromPaisa(value))}</dd>
    </div>
  );

  return (
    <div className="khata" id="khata">
      <div className="khata-leaf">
        <section aria-label={c.title} className="khata-page khata-left flex flex-col">
          <h2 className="flex items-baseline justify-between px-5 pt-4 pb-3 sm:px-7"><span className="text-xl font-bold">{c.title}</span><span className="text-ink-2">{c.hint}</span></h2>
          <div className="grid grid-cols-3 border-y border-line">
            {products.map((p, index) => {
              const inBill = bill[p.id] ?? 0;
              const left = p.stock - (books.sold[p.id] ?? 0) - inBill;
              return (
                <button key={p.id} type="button" disabled={left <= 0} onClick={() => change(p.id, 1)} aria-label={fill(c.add, { name: c.products[p.id] })}
                  className={clsx("relative px-3 py-3 text-left transition-colors active:bg-brand-soft disabled:opacity-50 sm:px-5", index % 3 && "border-l border-line", index > 2 && "border-t border-line", inBill ? "bg-brand-soft" : "hover:bg-page")}>
                  <span className="block font-medium">{c.products[p.id]}</span>
                  <span className="num block text-xl font-bold">{money(p.price)}</span>
                  <span className="num block text-sm text-ink-2">{fill(c.left, { stock: `${count(left)} ${c.units[p.unit]}` })}</span>
                  {inBill > 0 && <span className="num absolute top-3 right-3 min-w-6 rounded-sm bg-brand px-1.5 text-center text-sm leading-6 font-semibold text-on-brand max-sm:top-2 max-sm:right-2">{count(inBill)}</span>}
                </button>
              );
            })}
          </div>
          <ul className="min-h-28 flex-1 px-5 py-2 sm:px-7">
            {lines.map((p) => (
              <li key={p.id} className="flex min-h-11 items-center gap-2">
                <span className="flex-1">{c.products[p.id]}, <span className="num">{count(bill[p.id]!)} {c.units[p.unit]}</span></span>
                <span className="num font-medium">{money(fromPaisa(lineTotal(p.price, String(bill[p.id]))))}</span>
                <button type="button" aria-label={fill(c.less, { name: c.products[p.id] })} onClick={() => change(p.id, -1)} className="-mr-3 grid size-11 place-items-center text-ink-2 hover:text-khata"><Minus size={18} aria-hidden /></button>
              </li>
            ))}
            {!lines.length && <li className="grid h-24 place-items-center text-center text-ink-2">{c.empty}</li>}
          </ul>
          <div className="px-5 pb-5 sm:px-7">
            <p className="mb-3 flex items-baseline justify-between border-t border-line-strong pt-2"><span className="font-semibold">{c.total}</span><span className="num text-3xl font-extrabold">{money(fromPaisa(total))}</span></p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" disabled={!total} onClick={() => sell(false)} className="min-h-12 rounded-md bg-brand px-3 font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-45">{c.cash}</button>
              <button type="button" disabled={!total} onClick={() => sell(true)} className="min-h-12 rounded-md border border-khata px-3 font-semibold text-khata hover:bg-khata-soft disabled:opacity-45">{c.credit}</button>
            </div>
          </div>
        </section>
        <div className="khata-cover" aria-hidden="true"><span className="rounded-lg bg-white px-7 py-6"><Wordmark size={64} /></span><span className="mt-6 text-3xl font-bold">{c.cover}</span></div>
      </div>

      <section aria-label={c.book} className="khata-page khata-right flex flex-col">
        <h2 className="flex items-baseline justify-between px-5 pt-4 pb-3 sm:px-7"><span className="text-xl font-bold">{c.book}</span><span className="text-ink-2">{c.sample}</span></h2>
        <div className="khata-rule flex-1 border-t border-line-strong [--rule-x:5.75rem] sm:[--rule-x:6.75rem]">
          <Row time={c.col[0]} what={c.col[1]} amount={c.col[2]} head />
          <Row time="" what={c.opening} amount={money("4280")} />
          {books.entries.map((entry) => <Row key={entry.id} fresh time={c.now} what={entry.credit ? c.owed : c.sold} amount={money(entry.amount)} credit={entry.credit} />)}
          {Array.from({ length: 3 - books.entries.length }, (_, index) => <div key={index} className="h-11 border-b border-line" />)}
        </div>
        <p role="status" className={clsx("px-5 py-3 font-medium sm:px-7", books.last ? "text-green" : "text-ink-2")}>{books.last ? c.after : c.before}</p>
        <dl>
          {figure(c.cashBox, books.cash, books.last === "cash")}
          {figure(c.due, books.due, books.last === "credit", "text-khata")}
          {figure(c.profit, books.profit, books.last !== null, "text-green")}
        </dl>
      </section>
    </div>
  );
}

function Row({ time, what, amount, head, fresh, credit }: { time: string; what: string; amount: string; head?: boolean; fresh?: boolean; credit?: boolean }) {
  return (
    <div className={clsx("flex h-11 items-center border-b border-line pr-5 sm:pr-7", head && "text-sm text-ink-2")}>
      <span className="w-24 shrink-0 pl-5 text-sm text-ink-2 sm:w-28 sm:pl-7">{time}</span>
      <span className={clsx("min-w-0 flex-1 truncate pl-2", fresh && "ink-in", credit && "text-khata")}>{what}</span>
      <span className={clsx("num font-semibold", head && "font-normal", fresh && "ink-in", credit && "text-khata")}>{amount}</span>
    </div>
  );
}
