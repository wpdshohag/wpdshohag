"use client";

import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { fill, type Copy } from "./copy";

/**
 * One day whose figures add up: 5,000 in the box at opening, 2,000 to the supplier, 300 from Mr Karim, 200 of expenses,
 * and sales of 9,640 (7,890 cash, 1,250 bKash, 500 on credit). Change one and check the others.
 */
const running = [{ cash: "3000", sales: "0" }, { cash: "7280", sales: "4280" }, { cash: "8420", sales: "5620" }, { cash: "9800", sales: "8450" }, { cash: "10990", sales: "9640" }];
const sky = ["sky-morning", "sky-noon", "sky-afternoon", "sky-dusk", "night"];

export function Day({ c }: { c: Copy["day"] }) {
  const { money } = useI18n();
  const visuals = [<Purchase key="1" c={c.purchase} />, <Offline key="2" c={c.offline} />, <Ledger key="3" c={c.ledger} />, <Ask key="4" c={c.ask} />, <Close key="5" c={c.close} />];
  return (
    <section id="day" className="scroll-mt-16">
      <div className="wrap pt-24 pb-12 lg:pt-36 lg:pb-20">
        <h2 className="title">{c.title}</h2>
        <p className="lead mt-4">{c.lead}</p>
      </div>
      <ol>
        {c.scenes.map((scene, index) => (
          <li key={scene.time} className={clsx("border-t border-line bg-page text-ink", sky[index])}>
            <div className="wrap day-grid">
              <div className="day-margin">
                <div className="lg:sticky lg:top-28">
                  <p className="text-ink-2">{scene.part}</p>
                  <p className="num text-5xl leading-tight font-extrabold lg:text-6xl">{scene.time}</p>
                  <dl className="mt-3 flex gap-8 lg:mt-6 lg:block lg:space-y-3">
                    <div><dt className="text-sm text-ink-2">{c.cash}</dt><dd className="num text-lg font-semibold">{money(running[index].cash)}</dd></div>
                    <div><dt className="text-sm text-ink-2">{c.sales}</dt><dd className="num text-lg font-semibold">{money(running[index].sales)}</dd></div>
                  </dl>
                </div>
              </div>
              <div className="day-entry">
                <div>
                  <h3 className="text-3xl leading-tight font-bold lg:text-4xl">{scene.title}</h3>
                  <p className="mt-4 max-w-[34rem] text-lg leading-relaxed text-ink-2">{scene.body}</p>
                </div>
                <div className="min-w-0">{visuals[index]}</div>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const Sheet = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <div className="border border-line-strong bg-sheet">
    <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line-strong px-5"><p className="font-semibold">{title}</p>{aside}</div>
    {children}
  </div>
);
const Line = ({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) => (
  <div className={clsx("flex items-baseline justify-between gap-4 border-b border-line px-5 py-3 last:border-0", className)}><span>{label}</span><span className="num font-semibold">{value}</span></div>
);

function Purchase({ c }: { c: Copy["day"]["purchase"] }) {
  const { money } = useI18n();
  return (
    <Sheet title={c.from} aside={<span className="text-ink-2">{c.title}</span>}>
      <Line label={c.item} value={money("3600")} />
      <Line label={c.paid} value={money("2000")} />
      <Line label={c.due} value={money("1600")} className="text-khata" />
      <div className="border-t border-line-strong bg-brand-soft px-5 py-4">
        <p className="flex items-baseline justify-between gap-4"><span className="font-semibold">{c.average}</span><span className="num text-3xl font-extrabold text-brand-ink">{money("70.50")}</span></p>
        <p className="mt-1 text-ink-2">{c.old}. {c.now}.</p>
      </div>
    </Sheet>
  );
}

function Offline({ c }: { c: Copy["day"]["offline"] }) {
  const { money, count } = useI18n();
  const [online, setOnline] = useState(false);
  const [sales, setSales] = useState([{ n: 15, amount: "260", saved: true }, { n: 16, amount: "145", saved: false }]);
  const waiting = sales.filter((sale) => !sale.saved).length;
  // One by one, the way the real queue empties.
  useEffect(() => {
    if (!online || !waiting) return;
    const timer = setTimeout(() => setSales((now) => { const next = now.findIndex((sale) => !sale.saved); return now.map((sale, index) => (index === next ? { ...sale, saved: true } : sale)); }), 450);
    return () => clearTimeout(timer);
  }, [online, waiting, sales]);
  const sell = () => setSales((now) => { const n = now[now.length - 1].n + 1; return [...now, { n, amount: ["85", "320", "76", "190"][n % 4], saved: online }].slice(-4); });
  return (
    <div>
      <Sheet title={waiting ? fill(c.status, { n: count(waiting) }) : c.clear} aside={
        <button type="button" role="switch" aria-checked={online} aria-label={c.net} onClick={() => setOnline(!online)} className="-mr-2 flex min-h-11 items-center gap-2.5 px-2">
          <span className="whitespace-nowrap">{c.net} <strong className="font-semibold">{online ? c.on : c.off}</strong></span>
          <span className={clsx("flex h-6 w-11 rounded-sm border p-0.5 transition-colors", online ? "border-green bg-green" : "border-line-strong bg-sunk")}><span className={clsx("h-full w-4.5 rounded-xs bg-sheet transition-transform", online ? "translate-x-5" : "border border-line-strong")} /></span>
        </button>}>
        <ul className="min-h-52">
          {sales.map((sale) => (
            <li key={sale.n} className="flex h-13 items-center gap-4 border-b border-line px-5">
              <span className="flex-1">{fill(c.sale, { n: count(sale.n) })}</span>
              <span className={clsx("rounded-sm px-2 py-0.5 text-sm font-medium", sale.saved ? "bg-green-soft text-green-deep" : "bg-amber-soft text-amber")}>{sale.saved ? c.saved : c.waiting}</span>
              <span className="num w-14 text-right font-semibold">{money(sale.amount)}</span>
            </li>
          ))}
        </ul>
        <div className="p-3"><button type="button" onClick={sell} className="min-h-12 w-full rounded-md bg-brand font-semibold text-on-brand hover:bg-brand-hover">{c.sell}</button></div>
      </Sheet>
      <p role="status" className="mt-3 text-ink-2">{online ? c.done : c.hint}</p>
    </div>
  );
}

function Ledger({ c }: { c: Copy["day"]["ledger"] }) {
  const { money } = useI18n();
  const rows = [["1000", "1000"], ["500", "1500"], ["-300", "1200"]];
  return (
    <div>
      <Sheet title={c.title} aside={<span className="text-sm text-khata">{c.promise}</span>}>
        <table className="khata-rule w-full [--rule-x:3rem]">
          <thead className="text-sm text-ink-2"><tr className="border-b border-line"><th scope="col" className="py-2 pl-16 text-left font-normal">{c.col[0]}</th><th scope="col" className="px-2 text-right font-normal">{c.col[1]}</th><th scope="col" className="pr-5 text-right font-normal">{c.col[2]}</th></tr></thead>
          <tbody>
            {rows.map(([amount, balance], index) => (
              <tr key={balance} className="border-b border-line last:border-0">
                <th scope="row" className="py-3 pl-16 text-left font-normal">{c.rows[index]}</th>
                <td className={clsx("num px-2 text-right", index === 2 && "text-green")}>{money(amount)}</td>
                <td className={clsx("num pr-5 text-right font-semibold", index === 2 && "text-2xl font-extrabold text-khata")}>{money(balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sheet>
      <figure className="mt-4 ml-auto max-w-sm rounded-lg rounded-br-none bg-green-soft px-4 py-3"><figcaption className="text-sm font-medium text-green-deep">{c.tag}</figcaption><p className="mt-1">{c.message}</p></figure>
    </div>
  );
}

function Ask({ c }: { c: Copy["day"]["ask"] }) {
  const { money } = useI18n();
  const [picked, setPicked] = useState(0);
  return (
    <div>
      <div role="group" aria-label={c.label} className="flex flex-col items-start gap-2">
        {c.items.map((item, index) => (
          <button key={index} type="button" aria-pressed={picked === index} onClick={() => setPicked(index)}
            className={clsx("min-h-11 rounded-md border px-4 text-left font-medium", picked === index ? "border-ink bg-ink text-page" : "border-line-strong bg-sheet hover:border-ink")}>{item.q}</button>
        ))}
      </div>
      <div aria-live="polite" className="mt-4 min-h-54"><div className="border border-line-strong bg-sheet">
        {c.items[picked].rows.map(([label, amount], index, all) => <Line key={label} label={label} value={money(amount)} className={clsx(picked === 0 && index === all.length - 1 && "bg-green-soft text-xl font-bold text-green-deep")} />)}
      </div></div>
    </div>
  );
}

function Close({ c }: { c: Copy["day"]["close"] }) {
  const { money } = useI18n();
  return (
    <div>
      <Line label={c.sales} value={money("9640")} className="px-0! text-lg" />
      <Line label={c.cost} value={money("-8190")} className="px-0! text-lg" />
      <Line label={c.expense} value={money("-200")} className="px-0! text-lg" />
      <div className="border-t-2 border-ink pt-4">
        <p className="text-lg">{c.profit}</p>
        <p className="num text-7xl leading-tight font-extrabold text-green sm:text-8xl">{money("1250")}</p>
      </div>
      <dl className="mt-6 flex flex-wrap items-end gap-x-10 gap-y-3 border-t border-line pt-4">
        <div><dt className="text-ink-2">{c.expected}</dt><dd className="num text-xl font-semibold">{money("10990")}</dd></div>
        <div><dt className="text-ink-2">{c.counted}</dt><dd className="num text-xl font-semibold">{money("10990")}</dd></div>
        <p className="rounded-sm bg-green-soft px-3 py-1 font-semibold text-green-deep">{c.match}</p>
      </dl>
    </div>
  );
}
