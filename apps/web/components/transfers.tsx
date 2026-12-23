"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, type Branch, type Letterhead, type Page, type Product } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { compareQuantity, isZero, parseNumber } from "@/lib/money";
import { newClientId, useSave, useSession } from "@/lib/session";
import { useOtherBranches } from "./branches";
import { Paper, paperCell } from "./paper";
import { useToast } from "./providers";
import { SerialEntry } from "./serials";
import { Button, buttonClass, Empty, ErrorNote, inputClass, Loading, LoadError, PageHead, Pager, SearchBox, SelectField, Tag, TextField } from "./ui";

type Transfer = { id: string; number: string; note: string | null; occurred_at: string; direction: "in" | "out"; from: Branch; to: Branch; user: string; value?: string; items: { id: string; name: string; unit: string; quantity: string; serials: string[] }[] };

export function TransferList() {
  const { t, day, products, money } = useI18n();
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["transfers", page], placeholderData: (previous) => previous, queryFn: () => api<Page<Transfer>>("GET", `transfers?page=${page}`) });
  const make = <Link href="/transfers/new" className={buttonClass("primary")}>{t("transfer.new")}</Link>;
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />;
  if (!list.data) return <Loading />;
  if (list.data.meta.total === 0) return <><PageHead title={t("transfer.title")} /><Empty title={t("transfer.empty")} hint={t("transfer.empty.hint")}>{make}</Empty></>;
  return (
    <>
      <PageHead title={t("transfer.title")}>{make}</PageHead>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {list.data.data.map((row) => (
          <li key={row.id}>
            <Link href={`/transfers/view?id=${row.id}`} className="flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg leading-snug font-medium">{products(row.items.map((item) => item.name))}</span>
                <span className="num block truncate text-sm text-ink-2">{row.number}, {day(row.occurred_at)}, {row.user}</span>
              </span>
              <Tag tone={row.direction === "in" ? "green" : "neutral"}>{t(row.direction === "in" ? "transfer.in" : "transfer.out", { branch: (row.direction === "in" ? row.from : row.to).name })}</Tag>
              {row.value !== undefined && <span className="num w-20 text-right font-semibold max-sm:hidden">{money(row.value)}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <Pager {...list.data.meta} onChange={setPage} />
    </>
  );
}

export function TransferView() {
  const id = useSearchParams().get("id") ?? "";
  const { t, quantity, unit, count } = useI18n();
  const view = useQuery({ queryKey: ["transfers", id], queryFn: () => api<{ data: Transfer & { shop: Letterhead } }>("GET", `transfers/${id}`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const transfer = view.data;
  return (
    <>
      <div className="no-print"><PageHead title={`${t("transfer.one")} ${transfer.number}`}><Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button></PageHead></div>
      <Paper shop={transfer.shop} title={t("transfer.one")} number={transfer.number} date={transfer.occurred_at} signatures={[t("paper.received_sign"), t("paper.sent_sign")]} facts={[[t("transfer.from"), transfer.from.name], [t("transfer.to"), transfer.to.name]]}>
        <table className="w-full">
          <thead className="text-left text-sm"><tr className="border-b border-current"><th className="py-1.5 pr-2 font-medium">#</th><th className="font-medium">{t("product.name")}</th><th className="text-right font-medium">{t("pos.quantity")}</th></tr></thead>
          <tbody>
            {transfer.items.map((item, index) => (
              <tr key={item.id} className="align-top"><td className={clsx(paperCell, "num pr-2")}>{count(index + 1)}</td><td className={paperCell}>{item.name}{item.serials.length > 0 && <span className="block text-sm break-words">{item.serials.join(", ")}</span>}</td><td className={clsx(paperCell, "num text-right")}>{quantity(item.quantity)} {unit(item.unit)}</td></tr>
            ))}
          </tbody>
        </table>
        {transfer.note && <p className="mt-5">{transfer.note}</p>}
      </Paper>
    </>
  );
}

type Line = { product: Product; quantity: string; serials: string[] };
export function NewTransfer() {
  const { t, quantity: show, unit } = useI18n();
  const { shop, branch } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [clientId] = useState(newClientId);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const query = useDeferredValue(search.trim());
  const found = useQuery({ queryKey: ["products", "send", query], enabled: query !== "", queryFn: () => api<Page<Product>>("GET", `products?${new URLSearchParams({ search: query, per_page: "8" })}`) });
  const change = (id: string, patch: Partial<Line>) => setLines((all) => all.map((line) => (line.product.id === id ? { ...line, ...patch } : line)));
  const add = (product: Product) => { if (!lines.some((line) => line.product.id === product.id)) setLines([...lines, { product, quantity: "1", serials: [] }]); setSearch(""); };
  const amount = (line: Line) => parseNumber(line.quantity, 3) ?? "0";
  // Only a hint: a shop that lets its stock go below zero may still send it, and the server decides.
  const tooMuch = (line: Line) => compareQuantity(amount(line), line.product.stock) > 0;
  const ok = to && lines.length > 0 && lines.every((line) => !isZero(amount(line)));
  const save = useSave(() => api<{ data: Transfer }>("POST", "transfers", {
    client_id: clientId, to_branch_id: to, note: note.trim() || null,
    items: lines.map((line) => ({ variant_id: line.product.id, quantity: parseNumber(line.quantity, 3), ...(line.serials.length > 0 && { serials: line.serials }) })),
  }), { onSuccess: ({ data }) => { toast(t("transfer.done")); router.push(`/transfers/view?id=${data.id}`); } });
  return (
    <>
      <PageHead title={t("transfer.new")} />
      <form className="lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
        <section>
          <div className="relative px-4 pb-4 lg:pr-0 lg:pl-8">
            <div className="[&_input]:max-w-none"><SearchBox value={search} onChange={setSearch} placeholder={t("purchase.add_item")} /></div>
            {query && found.data && (
              <ul className="absolute inset-x-4 z-10 divide-y divide-line rounded-b-md border border-line-strong bg-sheet lg:right-0 lg:left-8">
                {found.data.data.length === 0 && <li className="px-3 py-3 text-ink-2">{t("common.nothing")}</li>}
                {found.data.data.map((product) => (
                  <li key={product.id}><button type="button" onClick={() => add(product)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left hover:bg-sunk"><span className="font-medium">{product.name}</span><span className="num text-ink-2">{t("pos.left", { stock: show(product.stock), unit: unit(product.unit) })}</span></button></li>
                ))}
              </ul>
            )}
          </div>
          <ErrorNote error={found.error} />
          <ul className="divide-y divide-line border-y border-line bg-sheet">
            {lines.length === 0 && <li className="px-4 py-10 text-ink-2 lg:px-8">{t("transfer.none")}</li>}
            {lines.map((line) => (
              <li key={line.product.id} className="px-4 py-3 lg:px-8">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1"><span className="block text-lg leading-snug font-medium">{line.product.name}</span><span className="num text-sm text-ink-2">{t("pos.left", { stock: show(line.product.stock), unit: unit(line.product.unit) })}</span></span>
                  <div className="w-24"><input inputMode="decimal" aria-label={`${t("pos.quantity")}: ${line.product.name}`} className={clsx(inputClass, "num text-right")} value={line.quantity} aria-invalid={isZero(amount(line)) || tooMuch(line)} onChange={(e) => change(line.product.id, { quantity: e.target.value })} /></div>
                  <span className="w-10 text-ink-2">{unit(line.product.unit)}</span>
                  <button type="button" aria-label={`${t("pos.remove")}: ${line.product.name}`} onClick={() => setLines(lines.filter((l) => l !== line))} className="grid size-9 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-khata-soft hover:text-khata"><X size={18} aria-hidden /></button>
                </div>
                {tooMuch(line) && <p className="mt-1 font-medium text-khata">{t("transfer.too_much", { stock: show(line.product.stock), unit: unit(line.product.unit) })}</p>}
                {line.product.tracks_serials && <SerialLine line={line} onChange={(serials) => change(line.product.id, { serials, ...(serials.length > Number(parseNumber(line.quantity, 3) ?? "0") && { quantity: String(serials.length) }) })} />}
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-4 px-4 py-6 lg:px-8 lg:pt-0">
          <p className="text-ink-2">{t("transfer.lead", { branch: (branch ?? shop.branches?.[0])?.name ?? "" })}</p>
          <Destination value={to} onChange={setTo} />
          <TextField optional label={t("common.note")} value={note} onChange={setNote} maxLength={255} />
          <ErrorNote error={save.error} />
          <Button type="submit" look="primary" className="min-h-13 w-full text-lg" busy={save.isPending} disabled={!ok}>{t("transfer.save")}</Button>
        </section>
      </form>
    </>
  );
}

/** Which branch it goes to. */
export function Destination({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t } = useI18n();
  const others = useOtherBranches();
  return (
    <SelectField required label={t("transfer.to")} value={value} onChange={onChange}>
      <option value="">{t("transfer.choose")}</option>
      {others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </SelectField>
  );
}

function SerialLine({ line, onChange }: { line: Line; onChange: (serials: string[]) => void }) {
  const known = useQuery({ queryKey: ["products", line.product.id, "serials"], queryFn: () => api<{ data: string[] }>("GET", `products/${line.product.id}/serials`).then((r) => r.data) });
  return <SerialEntry name={line.product.name} value={line.serials} known={known.data} needed={Number(parseNumber(line.quantity, 3) ?? "0")} onChange={onChange} />;
}
