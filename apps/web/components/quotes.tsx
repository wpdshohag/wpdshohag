"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, type Letterhead, type Page, type Party, type Product } from "@/lib/api";
import { dhakaDate } from "@/lib/date";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, lineTotal, paisa, parseNumber } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { newClientId, useSave, useSession } from "@/lib/session";
import { Paper, paperCell } from "./paper";
import { useToast } from "./providers";
import { Button, buttonClass, Choice, DateField, Dialog, Empty, ErrorNote, inputClass, Loading, LoadError, PageHead, Pager, SearchBox, Tag, TextArea, TextField } from "./ui";

type Status = "open" | "expired" | "sold" | "cancelled";
type Row = { id: string; number: string; total: string; sale_id: string | null; occurred_at: string; status: Status; valid_until: string; customer_id: string | null; customer: string | null; phone: string | null; user: string; products: string[] };
export type Quote = Row & { subtotal: string; discount: string; note: string | null; shop: Letterhead; items: { id: string; variant_id: string | null; name: string; unit: string; quantity: string; unit_price: string; line_total: string }[] };
const tone = { open: "green", expired: "amber", sold: "neutral", cancelled: "neutral" } as const;

export function QuoteList() {
  const { t, money, day, products } = useI18n();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status | "all">("all");
  const [page, setPage] = useState(1);
  const query = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: ["quotes", query, status, page], placeholderData: (previous) => previous,
    queryFn: () => api<Page<Row>>("GET", `quotes?${new URLSearchParams({ search: query, status: status === "all" ? "" : status, page: String(page) })}`),
  });
  const make = <Link href="/pos" className={buttonClass("primary")}>{t("quote.new")}</Link>;
  const blank = list.data?.meta.total === 0 && !query && status === "all";
  return (
    <>
      <PageHead title={t("quote.title")}>{!blank && make}</PageHead>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : blank ? <Empty title={t("quote.empty")} hint={t("quote.empty.hint")}>{make}</Empty> : (
        <>
          <div className="flex flex-wrap gap-2 px-4 pb-4 lg:px-8">
            <SearchBox value={search} placeholder={t("quote.search")} onChange={(v) => { setSearch(v); setPage(1); }} />
            <Choice hideLabel label={t("common.show")} value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={(["all", "open", "expired", "sold"] as const).map((value) => ({ value, label: value === "all" ? t("common.all") : t(`quote.${value}`) }))} />
          </div>
          {list.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
            <ul className="divide-y divide-line border-y border-line bg-sheet">
              {list.data.data.map((quote) => (
                <li key={quote.id}>
                  <Link href={`/quotes/view?id=${quote.id}`} className="flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg leading-snug font-medium">{quote.customer ?? products(quote.products)}</span>
                      <span className="num block truncate text-sm text-ink-2">{quote.number}, {day(quote.occurred_at)}{quote.status === "open" && `, ${t("quote.until", { date: day(quote.valid_until) })}`}</span>
                    </span>
                    <Tag tone={tone[quote.status]}>{t(`quote.${quote.status}`)}</Tag>
                    <span className="num w-20 text-right text-lg font-semibold sm:w-24">{money(quote.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
    </>
  );
}

export function QuoteView() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, fullDay, count } = useI18n();
  const toast = useToast();
  const [longer, setLonger] = useState<string | null>(null);
  const view = useQuery({ queryKey: ["quotes", id], queryFn: () => api<{ data: Quote }>("GET", `quotes/${id}`).then((r) => r.data) });
  const change = useSave((body: object) => api("PATCH", `quotes/${id}`, body), { onSuccess: () => { toast(t("common.saved")); setLonger(null); } });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const quote = view.data;
  const live = quote.status === "open" || quote.status === "expired";
  const message = t("quote.message", {
    shop: quote.shop.name, number: quote.number, total: money(quote.total), date: fullDay(quote.valid_until),
    items: quote.items.map((item) => `${item.name} ${quantity(item.quantity)} ${unit(item.unit)}: ${money(item.line_total)}`).join("\n"),
  });
  return (
    <>
      <div className="no-print">
        <PageHead title={`${t("quote.one")} ${quote.number}`}>
          <div className="flex flex-wrap gap-2">
            {live && <Button className="text-khata" disabled={change.isPending} onClick={() => change.mutate({ status: "cancelled" })}>{t("quote.cancel")}</Button>}
            {live && <Button onClick={() => setLonger(quote.valid_until < dhakaDate() ? dhakaDate(7) : quote.valid_until)}>{t("quote.longer")}</Button>}
            {quote.phone && <a className={buttonClass()} href={`https://wa.me/88${quote.phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">{t("receipt.whatsapp")}</a>}
            <Button onClick={() => window.print()}>{t("receipt.print")}</Button>
            {quote.status === "open" && <Link href={`/pos?quote=${quote.id}`} className={buttonClass("primary")}>{t("quote.sell")}</Link>}
            {quote.sale_id && <Link href={`/sales/view?id=${quote.sale_id}`} className={buttonClass("primary")}>{t("pos.receipt")}</Link>}
          </div>
        </PageHead>
        <p className="px-4 pb-4 lg:px-8"><Tag tone={tone[quote.status]}>{t(`quote.${quote.status}`)}</Tag></p>
        <div className="px-4 empty:hidden lg:px-8"><ErrorNote error={change.error} /></div>
      </div>
      <Paper shop={quote.shop} title={t("quote.one")} number={quote.number} date={quote.occurred_at} signatures={[t("paper.customer_sign"), t("paper.shop_sign")]}
        facts={[[t("pos.customer"), <>{quote.customer ?? t("common.walkin")}{quote.phone && <span className="num block font-normal">{quote.phone}</span>}</>], [t("quote.valid"), fullDay(quote.valid_until)]]}>
        <table className="w-full">
          <thead className="text-left text-sm"><tr className="border-b border-current"><th className="py-1.5 pr-2 font-medium">#</th><th className="font-medium">{t("product.name")}</th><th className="text-right font-medium">{t("pos.quantity")}</th><th className="px-3 text-right font-medium max-sm:hidden print:table-cell">{t("quote.price")}</th><th className="text-right font-medium">{t("common.total")}</th></tr></thead>
          <tbody>
            {quote.items.map((item, index) => (
              <tr key={item.id} className="align-top"><td className={clsx(paperCell, "num pr-2")}>{count(index + 1)}</td><td className={paperCell}>{item.name}</td><td className={clsx(paperCell, "num text-right")}>{quantity(item.quantity)} {unit(item.unit)}</td><td className={clsx(paperCell, "num px-3 text-right max-sm:hidden print:table-cell")}>{money(item.unit_price)}</td><td className={clsx(paperCell, "num text-right")}>{money(item.line_total)}</td></tr>
            ))}
          </tbody>
        </table>
        <dl className="mt-3 ml-auto w-64 space-y-1">
          {!isZero(quote.discount) && <><div className="flex justify-between"><dt>{t("receipt.subtotal")}</dt><dd className="num">{money(quote.subtotal)}</dd></div><div className="flex justify-between"><dt>{t("pos.discount")}</dt><dd className="num">−{money(quote.discount)}</dd></div></>}
          <div className="flex justify-between border-t border-current pt-1 text-xl font-bold"><dt>{t("common.total")}</dt><dd className="num">{money(quote.total)}</dd></div>
        </dl>
        {quote.note && <p className="mt-5 whitespace-pre-line">{quote.note}</p>}
      </Paper>
      {longer !== null && (
        <Dialog title={t("quote.longer")} onClose={() => setLonger(null)}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); change.mutate({ valid_until: longer }); }}>
            <DateField required label={t("quote.valid")} value={longer} onChange={setLonger} days={[7, 15, 30]} />
            <ErrorNote error={change.error} />
            <Button type="submit" look="primary" className="w-full" busy={change.isPending} disabled={!longer}>{t("common.save")}</Button>
          </form>
        </Dialog>
      )}
    </>
  );
}

type Line = { product: Product; quantity: string; typed?: boolean };
/** Writes the goods on the bill as an offer. Nothing leaves the stock and no money is counted. */
export function QuoteForm({ lines, discount, customer, onClose, onSaved }: { lines: Line[]; discount: string; customer: Party | null; onClose: () => void; onSaved: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const router = useRouter();
  const { can } = useSession();
  const [clientId] = useState(newClientId);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ name: "", phone: "", until: dhakaDate(7), note: "" });
  const set = (field: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const price = (line: Line) => prices[line.product.id] ?? line.product.sale_price.replace(/\.00$/, "");
  const total = lines.reduce((sum, line) => sum + lineTotal(parseNumber(price(line)) ?? "0", parseNumber(line.quantity, 3) ?? "0"), 0n) - paisa(discount);
  const known = customer && !customer.draft ? customer : null;
  const save = useSave(() => api<{ data: Quote }>("POST", "quotes", {
    client_id: clientId, discount, valid_until: form.until, note: form.note.trim() || null,
    ...(known ? { customer_id: known.id } : { customer_name: customer?.name ?? (form.name.trim() || null), customer_phone: customer?.phone ?? normalizePhone(form.phone) }),
    items: lines.map((line) => ({ variant_id: line.typed ? null : line.product.id, ...(line.typed && { name: line.product.name }), quantity: parseNumber(line.quantity, 3), unit_price: parseNumber(price(line)) })),
  }), { onSuccess: ({ data }) => { onSaved(); router.push(`/quotes/view?id=${data.id}`); } });
  const bad = lines.some((line) => !parseNumber(price(line))) || total < 0n || (form.phone !== "" && !normalizePhone(form.phone));
  return (
    <Dialog title={t("quote.make")} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-ink-2">{t("quote.lead")}{can("discount_freely") && ` ${t("quote.lead.price")}`}</p>
        <ul className="divide-y divide-line border-y border-line">
          {lines.map((line) => (
            <li key={line.product.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1"><span className="block leading-snug font-medium">{line.product.name}</span><span className="num text-sm text-ink-2">{quantity(parseNumber(line.quantity, 3) ?? "0")} {unit(line.product.unit)}</span></span>
              {can("discount_freely") && !line.typed ? <div className="w-28"><input inputMode="decimal" aria-label={`${t("quote.price")}: ${line.product.name}`} className={clsx(inputClass, "num text-right")} value={price(line)} aria-invalid={!parseNumber(price(line))} onChange={(e) => { setPrices((all) => ({ ...all, [line.product.id]: e.target.value })); save.reset(); }} /></div> : <span className="num font-medium">{money(line.product.sale_price)}</span>}
            </li>
          ))}
        </ul>
        <p className="flex items-baseline justify-between"><span className="text-lg font-semibold">{t("common.total")}</span><strong className="num text-3xl font-bold">{money(fromPaisa(total < 0n ? 0n : total))}</strong></p>
        {customer ? <p>{t("pos.customer")}: <span className="font-medium">{customer.name}</span></p> : (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField data-focus optional label={t("quote.for")} value={form.name} onChange={set("name")} maxLength={120} />
            <TextField optional type="tel" label={t("common.phone")} value={form.phone} onChange={set("phone")} error={form.phone !== "" && !normalizePhone(form.phone) ? t("error.field") : undefined} />
          </div>
        )}
        <DateField required label={t("quote.valid")} value={form.until} onChange={set("until")} days={[3, 7, 15]} />
        <TextArea optional rows={2} label={t("common.note")} placeholder={t("quote.note.example")} value={form.note} onChange={set("note")} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={bad || !form.until}>{t("quote.save")}</Button>
      </form>
    </Dialog>
  );
}
