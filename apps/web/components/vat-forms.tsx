"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { bangla, useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, sumQuantity, trimQuantity } from "@/lib/money";
import { useSession, useShopDetails } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { saveTable } from "@/lib/table";
import { taxPeriod, type LargeBills, type Register, type RegisterPage, type Span, type VatReturn } from "@/lib/vat";
import { Button, buttonClass, Choice, Empty, Loading, LoadError, PageHead, SearchBox } from "./ui";
import { Signer } from "./vat-invoice";

type Tab = "return" | "register" | "large";
type Range = { from: string; to: string };
const step = "grid size-11 place-items-center rounded-md border border-line-strong bg-sheet hover:bg-sunk disabled:opacity-40";

/** Everything the monthly VAT return needs, read from the shop's own sales and purchases. */
export function VatForms() {
  const { t, month } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { can } = useSession();
  const shop = useShopDetails();
  const tab = (["register", "large"] as const).find((name) => name === params.get("form")) ?? "return";
  const product = params.get("product");
  const [span, setSpan] = useState<Span>("month");
  const [back, setBack] = useState(0);
  const range = taxPeriod(span, back);
  if (shop.error) return <LoadError error={shop.error} retry={() => shop.refetch()} />;
  if (!shop.data) return <Loading />;
  if (shop.data.vat_rate === null) {
    return <><PageHead title={t("mushak.title")} /><Empty title={t("mushak.off")} hint={t("mushak.off.hint")}>{can("manage_shop") && <Link href="/settings" className={buttonClass("primary")}>{t("nav.settings")}</Link>}</Empty></>;
  }
  const label = span === "month" ? month(range.from.slice(0, 7)) : t("mushak.months", { from: month(range.from.slice(0, 7)), to: month(range.to.slice(0, 7)) });
  return (
    <>
      <div className="no-print">
        <PageHead title={t("mushak.title")} />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 pb-5 lg:px-8">
          <Choice<Tab> hideLabel label={t("mushak.form")} value={tab} onChange={(form) => router.replace(`/vat?form=${form}`)}
            options={[{ value: "return", label: t("mushak.return") }, { value: "register", label: t("mushak.register") }, { value: "large", label: t("mushak.large") }]} />
          <div className="flex flex-wrap items-center gap-2">
            <Choice<Span> hideLabel label={t("mushak.span")} value={span} onChange={(next) => { setSpan(next); setBack(0); }} options={[{ value: "month", label: t("mushak.span.month") }, { value: "quarter", label: t("mushak.span.quarter") }]} />
            <div className="flex items-center gap-2"><button type="button" className={step} aria-label={t("common.previous")} onClick={() => setBack(back + 1)}><ChevronLeft size={20} aria-hidden /></button>
            <p className="min-w-36 text-center font-medium">{label}</p>
            <button type="button" className={step} aria-label={t("common.next")} disabled={back === 0} onClick={() => setBack(back - 1)}><ChevronRight size={20} aria-hidden /></button></div>
          </div>
        </div>
      </div>
      {tab === "return" ? <Return range={range} label={label} /> : tab === "large" ? <Large range={range} /> : product ? <RegisterSheet key={product} id={product} range={range} /> : <RegisterList range={range} />}
    </>
  );
}

function useForm<T>(path: string, range: Range) {
  return useQuery({ queryKey: ["vat", path, range.from, range.to], queryFn: () => api<{ data: T }>("GET", `vat/${path}?from=${range.from}&to=${range.to}`).then((r) => r.data) });
}

/** The figures for each note of the return. The shop types them on the government's own site, so this is a list and not a copy of the form. */
function Return({ range, label }: { range: Range; label: string }) {
  const { t, money, count, quantity } = useI18n();
  const { can } = useSession();
  const form = useForm<VatReturn>("return", range);
  if (form.error) return <LoadError error={form.error} retry={() => form.refetch()} />;
  if (!form.data) return <Loading />;
  const r = form.data;
  const row = (note: number | null, text: ReactNode, vat: string, value?: string, strong = false) => (
    <tr key={`${note}${text}`} className={strong ? "border-y border-line-strong font-semibold" : "border-b border-line"}>
      <td className="num w-16 py-2.5 pl-4 align-top text-ink-2 lg:w-24 lg:pl-8">{note !== null && count(note)}</td>
      <td className="py-2.5 pl-4">{text}</td>
      <td className="num py-2.5 pl-3 text-right align-top max-sm:hidden">{value !== undefined && money(value)}</td>
      <td className="num py-2.5 pr-4 pl-3 text-right align-top lg:pr-8">{money(vat)}</td>
    </tr>
  );
  const part = (key: StringKey) => <tr><th colSpan={4} className="bg-sunk px-4 py-2 text-left font-semibold lg:px-8">{t(key)}</th></tr>;
  return (
    <div className="print-a4">
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 pb-5 lg:px-8">
        <p><span className="block text-ink-2">{t(r.payable.startsWith("-") ? "mushak.left_over" : "mushak.payable")}, {label}</span><strong className={clsx("num text-4xl leading-tight font-bold", r.payable.startsWith("-") ? "text-green" : !isZero(r.payable) && "text-khata")}>{money(r.payable.replace("-", ""))}</strong></p>
        <Button className="no-print" onClick={() => window.print()}>{t("receipt.print")}</Button>
      </div>
      <table className="khata-rule w-full border-y border-line bg-sheet [--rule-x:4rem] lg:[--rule-x:6rem]">
        <caption className="sr-only">{t("mushak.return")}</caption>
        <thead className="text-sm text-ink-2"><tr className="border-b border-line"><th className="py-2 pl-4 text-left font-medium lg:pl-8">{t("mushak.note")}</th><th className="py-2 pl-4 text-left font-medium">{t("mushak.what")}</th><th className="py-2 pl-3 text-right font-medium max-sm:hidden">{t("mushak.value")}</th><th className="py-2 pr-4 pl-3 text-right font-medium lg:pr-8">{t("vat.title")}</th></tr></thead>
        <tbody>
          {part("mushak.supplies")}
          {r.supplies.length === 0 && <tr><td /><td colSpan={3} className="px-4 py-2.5 text-ink-2">{t("mushak.nothing_sold")}</td></tr>}
          {r.supplies.map((s) => row(s.note, t(`mushak.note.${s.note}` as StringKey, { rate: quantity(s.rate) }), s.vat, s.value))}
          {row(9, t("mushak.output"), r.output, undefined, true)}
          {part("mushak.purchases")}
          {r.purchases.map((p) => row(p.note || null, <>{t(`mushak.note.${p.note}` as StringKey)}{[0, 21].includes(p.note) && <span className="block text-sm text-ink-2">{t(`mushak.note.${p.note}.hint` as StringKey)}</span>}</>, p.vat, p.value))}
          {row(23, t("mushak.credit"), r.credit, undefined, true)}
          {part("mushak.adjust")}
          {row(27, t("mushak.note.27"), r.purchase_returns)}
          {row(32, t("mushak.note.32"), r.credit_notes)}
          {row(35, t("mushak.net"), r.net, undefined, true)}
          {row(50, t("mushak.surplus"), r.surplus)}
          {row(36, t(r.payable.startsWith("-") ? "mushak.left_over" : "mushak.payable"), r.payable, undefined, true)}
          {part("mushak.books")}
          {row(null, t("mushak.owed_before"), r.owed_before)}
          {row(null, t("mushak.paid"), r.paid)}
          {row(null, t("mushak.owed_after"), r.owed_after, undefined, true)}
        </tbody>
      </table>
      <div className="max-w-prose space-y-2 px-4 py-5 text-ink-2 lg:px-8">
        {r.sales_without_vat > 0 && <p className="font-medium text-amber">{t("mushak.without", { count: r.sales_without_vat })}</p>}
        <p>{t("mushak.limits")}</p>
        {can("manage_cash") && <p className="no-print">{t("mushak.pay.hint")} <Link href="/cash" className="font-medium text-brand-ink underline underline-offset-2">{t("nav.cash")}</Link></p>}
      </div>
    </div>
  );
}

function RegisterList({ range }: { range: Range }) {
  const { t, quantity, unit } = useI18n();
  const [search, setSearch] = useState("");
  const query = useDeferredValue(search.trim().toLowerCase());
  const list = useForm<RegisterPage[]>("register", range);
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  if (list.data.length === 0) return <Empty title={t("mushak.register.empty")} hint={t("mushak.register.empty.hint")} />;
  const rows = list.data.filter((p) => p.name.toLowerCase().includes(query));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 pb-4 lg:px-8"><p className="max-w-prose text-ink-2">{t("mushak.register.lead")}</p><div className="w-full sm:w-72"><SearchBox value={search} onChange={setSearch} placeholder={t("mushak.register.find")} /></div></div>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {rows.length === 0 && <li className="px-4 py-8 text-ink-2 lg:px-8">{t("common.nothing")}</li>}
        {rows.map((p) => (
          <li key={p.id}><Link href={`/vat?form=register&product=${p.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 px-4 py-2 hover:bg-sunk lg:px-8">
            <span className="text-lg font-medium">{p.name}</span>
            <span className="num text-ink-2">{t("mushak.register.row", { opening: quantity(p.opening), arrived: quantity(p.arrived), gone: quantity(p.gone), closing: quantity(p.closing), unit: unit(p.unit) })}</span>
          </Link></li>
        ))}
      </ul>
    </>
  );
}

const cell = "border border-current/50 px-1 py-1 align-top";
const right = clsx(cell, "num text-right whitespace-nowrap");
/** The 26 columns of the form, with the words it uses. */
const GROUPS: [string, number][] = [["", 2], ["বিক্রয়যোগ্য পণ্যের প্রারম্ভিক জের", 2], ["ক্রয়", 2], ["মোট পণ্য", 2], ["বিক্রেতার তথ্য", 3], ["ক্রয় চালানপত্র/বিল অব এন্ট্রির বিবরণ", 2], ["বিক্রিত/সরবরাহকৃত পণ্যের বিবরণ", 5], ["ক্রেতার তথ্য", 3], ["বিক্রয় চালানপত্রের বিবরণ", 2], ["পণ্যের প্রান্তিক জের", 2], ["", 1]];
const COLUMNS = ["ক্রমিক সংখ্যা", "তারিখ", "পরিমাণ (একক)", "মূল্য (সকল প্রকার কর ব্যতীত)", "পরিমাণ (একক)", "মূল্য (সকল প্রকার কর ব্যতীত)", "পরিমাণ (একক)", "মূল্য (সকল প্রকার কর ব্যতীত)", "নাম", "ঠিকানা", "নিবন্ধন/তালিকাভুক্তি/জাতীয় পরিচয়পত্র নং", "নম্বর", "তারিখ", "বিবরণ", "পরিমাণ", "করযোগ্য মূল্য (সকল প্রকার কর ব্যতীত)", "সম্পূরক শুল্ক (যদি থাকে)", "মূসক", "নাম", "ঠিকানা", "নিবন্ধন/তালিকাভুক্তি/জাতীয় পরিচয়পত্র নং", "নম্বর", "তারিখ", "পরিমাণ (একক)", "মূল্য (সকল প্রকার কর ব্যতীত)", "মন্তব্য"];
const DATES = new Set([2, 13, 23]);
const NUMBERS = new Set([3, 4, 5, 6, 7, 8, 15, 16, 17, 18, 24, 25]);

function RegisterSheet({ id, range }: { id: string; range: Range }) {
  const { t } = useI18n();
  const shop = useShopDetails().data;
  const view = useForm<Register>(`register/${id}`, range);
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const page = view.data;
  const { amount, quantity, count, fullDay, shortDay, unit } = bangla;
  // The same rows go on paper in Bangla digits and into the file as plain numbers.
  const rows = (paper: boolean) => page.rows.map((r, index) => {
    const q = (value: string | null) => (value === null ? "" : paper ? quantity(value) : trimQuantity(value));
    const m = (value: string | null) => (value === null ? "" : paper ? amount(value) : value);
    const d = (value: string) => (paper ? shortDay(value) : value.length === 10 ? value : dhakaDate(0, value));
    const sold = r.type === "sale";
    return [
      paper ? count(index + 1) : String(index + 1), d(r.at), q(r.opening_quantity), m(r.opening_value), q(r.in_quantity), m(r.in_value), q(sumQuantity(r.opening_quantity, r.in_quantity ?? "0")), m(fromPaisa(paisa(r.opening_value) + paisa(r.in_value ?? "0"))),
      r.seller?.name ?? "", r.seller?.address ?? "", r.seller?.party_id ?? "", r.bill?.number ?? "", r.bill ? d(r.bill.date) : "",
      sold ? page.name : "", q(r.out_quantity), m(r.out_value), sold ? m("0.00") : "", m(r.vat), r.buyer?.name ?? "", r.buyer?.address ?? "", r.buyer?.party_id ?? "", r.invoice?.number ?? "", r.invoice ? d(r.invoice.at) : "",
      q(r.closing_quantity), m(r.closing_value), ["sale", "purchase"].includes(r.type) ? "" : [bangla.t(`move.${r.type}` as StringKey), r.note, r.reason].filter(Boolean).join(", "),
    ];
  });
  return (
    <>
      <div className="no-print flex flex-wrap items-center justify-between gap-3 px-4 pb-4 lg:px-8">
        <h2 className="text-xl font-semibold">{page.name}</h2>
        <div className="flex flex-wrap gap-2">
          <Link href="/vat?form=register" className={buttonClass()}>{t("mushak.register.back")}</Link>
          <Button onClick={() => saveTable(`mushak-6.2.1-${range.from.slice(0, 7)}`, [COLUMNS.map((c, i) => `(${i + 1}) ${c}`), ...rows(false)])}>{t("mushak.excel")}</Button>
          <Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button>
        </div>
      </div>
      <article className="paper-wide mx-4 border border-line-strong bg-white p-4 text-[#17191c] lg:mx-8">
        <FormHead form="মূসক-৬.২.১" title="ক্রয়-বিক্রয় হিসাব" rule="[বিধি ৪০ এর উপ-বিধি (১) এর দফা (খখ) ও বিধি ৪১(ক) দ্রষ্টব্য]" lead="(পণ্য বা সেবা প্রক্রিয়াকরণে সম্পৃক্ত নয় এমন নিবন্ধিত বা তালিকাভুক্ত ব্যক্তির জন্য প্রযোজ্য)" />
        <p className="mt-2">প্রতিষ্ঠানের নাম, ঠিকানা ও বিন: <b className="font-semibold">{[shop?.letterhead.name, shop?.letterhead.address, shop?.letterhead.vat_number].filter(Boolean).join(", ")}</b></p>
        <p>পণ্য: <b className="font-semibold">{page.name}</b> ({unit(page.unit)}), সময়: {fullDay(range.from)} থেকে {fullDay(range.to)}</p>
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={t("mushak.register")}>
          <table className="w-max min-w-full border-collapse text-xs print:w-full print:min-w-0 print:text-[6.5px]">
            <thead className="text-center">
              <tr>{GROUPS.map(([label, size], i) => <th key={i} colSpan={size} className={clsx(cell, "font-semibold")}>{label}</th>)}</tr>
              <tr>{COLUMNS.map((label, i) => <th key={i} className={clsx(cell, "max-w-24 leading-tight font-medium")}>{label}</th>)}</tr>
              <tr>{COLUMNS.map((_, i) => <td key={i} className="border border-current/50">({count(i + 1)})</td>)}</tr>
            </thead>
            <tbody>
              {rows(true).map((cells, r) => <tr key={page.rows[r].id}>{cells.map((text, i) => <td key={i} className={NUMBERS.has(i + 1) ? right : clsx(cell, DATES.has(i + 1) ? "num whitespace-nowrap" : "max-w-40")}>{text}</td>)}</tr>)}
              {page.rows.length === 0 && <tr><td colSpan={26} className={clsx(cell, "py-4 text-center")}>এই সময়ে কোনো লেনদেন নেই</td></tr>}
              <tr className="font-semibold"><td colSpan={23} className={right}>প্রান্তিক জের</td><td className={right}>{quantity(page.closing.quantity)}</td><td className={right}>{amount(page.closing.value)}</td><td className={cell} /></tr>
            </tbody>
          </table>
        </div>
      </article>
      <p className="no-print max-w-prose px-4 py-4 text-ink-2 lg:px-8">{t("mushak.register.cost")}</p>
    </>
  );
}

function FormHead({ form, title, rule, lead }: { form: string; title: string; rule: string; lead?: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="w-20 max-sm:hidden" />
      <div className="text-center leading-snug"><p>গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</p><p>জাতীয় রাজস্ব বোর্ড</p><h3 className="mt-1 text-lg font-bold">{title}</h3>{lead && <p className="text-sm">{lead}</p>}<p className="text-sm">{rule}</p></div>
      <span className="shrink-0 border border-current px-2 py-0.5 font-semibold">{form}</span>
    </div>
  );
}

function Large({ range }: { range: Range }) {
  const { t } = useI18n();
  const shop = useShopDetails().data;
  const view = useForm<LargeBills>("large-bills", range);
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const { amount, count, fullDay } = bangla;
  const { purchases, sales } = view.data;
  const head = (who: string) => ["ক্রমিক নং", "চালানপত্র নং", "ইস্যুর তারিখ", "মূল্য", `${who} নাম`, `${who} ঠিকানা`, `${who} বিআইএন/জাতীয় পরিচয়পত্র নং`];
  const parts = [["অংশ-ক: ক্রয় হিসাব তথ্য", head("বিক্রেতার"), purchases, "purchases"], ["অংশ-খ: বিক্রয় হিসাব তথ্য", head("ক্রেতার"), sales, "sales"]] as const;
  return (
    <>
      <div className="no-print flex flex-wrap items-center justify-between gap-3 px-4 pb-4 lg:px-8">
        <p className="max-w-prose text-ink-2">{t("mushak.large.lead")}</p>
        <div className="flex gap-2">
          <Button onClick={() => saveTable(`mushak-6.10-${range.from.slice(0, 7)}`, parts.flatMap(([title, columns, rows]) => [[title], columns, ...rows.map((b, i) => [String(i + 1), b.number, b.date, b.total, b.name ?? "", b.address ?? "", b.party_id ?? ""])]))}>{t("mushak.excel")}</Button>
          <Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button>
        </div>
      </div>
      <article className="paper mx-4 max-w-4xl border border-line-strong bg-white p-5 text-[#17191c] sm:px-8 lg:mx-8">
        <FormHead form="মূসক-৬.১০" title="২ (দুই) লক্ষ টাকার অধিক মূল্যমানের ক্রয়-বিক্রয় চালানপত্রের তথ্য" rule="[বিধি ৪২ এর উপ-বিধি (১) দ্রষ্টব্য]" />
        <p className="mt-4">নিবন্ধিত/তালিকাভুক্ত ব্যক্তির নাম: <b className="font-semibold">{shop?.name}</b></p>
        <p>বিআইএন: <b className="font-semibold">{shop?.vat_number}</b></p>
        <p>সময়: {fullDay(range.from)} থেকে {fullDay(range.to)}</p>
        {parts.map(([title, columns, rows, kind]) => (
          <section key={kind} className="mt-5 overflow-x-auto">
            <h4 className="font-semibold">{title}</h4>
            <table className="mt-1 w-full min-w-[40rem] border-collapse text-sm print:min-w-0">
              <thead><tr>{columns.map((c) => <th key={c} className={clsx(cell, "leading-tight font-medium")}>{c}</th>)}</tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={7} className={clsx(cell, "py-3 text-center")}>এই সময়ে ২ লক্ষ টাকার বেশি কোনো চালান নেই</td></tr>}
                {rows.map((b, i) => <tr key={b.id}><td className={clsx(cell, "num text-center")}>{count(i + 1)}</td><td className={cell}><Link href={`/${kind}/view?id=${b.id}`} className="underline underline-offset-2 print:no-underline">{b.number}</Link></td><td className={cell}>{fullDay(b.date)}</td><td className={right}>{amount(b.total)}</td><td className={cell}>{b.name}</td><td className={cell}>{b.address}</td><td className={cell}>{b.party_id}</td></tr>)}
              </tbody>
            </table>
          </section>
        ))}
        <Signer facts={[["দায়িত্বপ্রাপ্ত ব্যক্তির স্বাক্ষর", null], ["নাম", shop?.vat_signer_name ?? null], ["তারিখ", null]]} />
      </article>
    </>
  );
}
