"use client";

import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { api, type Page, type Product } from "@/lib/api";
import { barcode } from "@/lib/barcode";
import { useI18n } from "@/lib/i18n";
import { parseNumber } from "@/lib/money";
import { useSave, useSession } from "@/lib/session";
import { Button, ErrorNote, inputClass, PageHead, SearchBox, SelectField } from "./ui";

/** Sizes in millimetres. The A4 sheet is the common 4 by 10 sticker of 52.5 × 29.7. */
const PAPERS = {
  a4: { page: "210mm 297mm", width: 52.5, height: 29.7, sheet: true },
  roll: { page: "50mm 25mm", width: 50, height: 25, sheet: false },
  roll_small: { page: "38mm 25mm", width: 38, height: 25, sheet: false },
} as const;
type Paper = keyof typeof PAPERS;
type Row = { product: Product; count: string };
const MOST = 500;
const wantedCopies = (row: Row) => (row.product.barcode && barcode(row.product.barcode) ? Number(parseNumber(row.count, 0) ?? "0") : 0);

export function Labels() {
  const first = useSearchParams().get("id");
  const { t, count, quantity, unit } = useI18n();
  const { can } = useSession();
  const [chosen, setChosen] = useState<Row[] | null>(null);
  const [search, setSearch] = useState("");
  const [paper, setPaper] = useState<Paper>("a4");
  const [show, setShow] = useState({ shop: true, price: true });
  const query = useDeferredValue(search.trim());
  const found = useQuery({ queryKey: ["products", "labels", query], enabled: query !== "", queryFn: () => api<Page<Product>>("GET", `products?${new URLSearchParams({ search: query, per_page: "8" })}`) });
  const given = useQuery({ queryKey: ["products", "one", first], enabled: !!first, queryFn: () => api<{ data: Product }>("GET", `products/${first}`).then((r) => r.data) });
  // Until something is changed here, the list holds the product this page was opened for.
  const rows: Row[] = chosen ?? (given.data ? [{ product: given.data, count: "1" }] : []);
  const make = useSave((product: Product) => api<{ data: Product }>("POST", `products/${product.id}/barcode`).then((r) => r.data), {
    onSuccess: (made) => setChosen(rows.map((row) => (row.product.id === made.id ? { ...row, product: made } : row))),
  });
  const add = (product: Product) => { if (!rows.some((row) => row.product.id === product.id)) setChosen([...rows, { product, count: "1" }]); setSearch(""); };
  const total = rows.reduce((sum, row) => sum + wantedCopies(row), 0);
  const labels = rows.flatMap((row) => Array.from({ length: Math.min(wantedCopies(row), MOST) }, () => row.product)).slice(0, MOST);
  const size = PAPERS[paper];

  return (
    <>
      <div className="no-print">
        <PageHead title={t("label.title")}><Button look="primary" disabled={labels.length === 0} onClick={() => window.print()}>{t("label.print", { count: labels.length })}</Button></PageHead>
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
          <section>
            <div className="relative px-4 pb-4 lg:pr-0 lg:pl-8">
              <p className="mb-3 text-ink-2">{t("label.lead")}</p>
              <div className="[&_input]:max-w-none"><SearchBox value={search} onChange={setSearch} placeholder={t("purchase.add_item")} /></div>
              {query && found.data && (
                <ul className="absolute inset-x-4 z-10 divide-y divide-line rounded-b-md border border-line-strong bg-sheet lg:right-0 lg:left-8">
                  {found.data.data.length === 0 && <li className="px-3 py-3 text-ink-2">{t("common.nothing")}</li>}
                  {found.data.data.map((product) => <li key={product.id}><button type="button" onClick={() => add(product)} className="min-h-12 w-full px-3 text-left font-medium hover:bg-sunk">{product.name}</button></li>)}
                </ul>
              )}
            </div>
            <ErrorNote error={found.error ?? given.error ?? make.error} />
            <ul className="divide-y divide-line border-y border-line bg-sheet">
              {rows.length === 0 && <li className="px-4 py-10 text-ink-2 lg:px-8">{t("label.empty")}</li>}
              {rows.map((row) => {
                const { product } = row;
                const readable = !!product.barcode && !!barcode(product.barcode);
                const stock = Math.max(0, Math.floor(Number(product.stock)));
                const set = (value: string) => setChosen(rows.map((r) => (r === row ? { ...r, count: value } : r)));
                return (
                  <li key={product.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-8">
                    <span className="min-w-40 flex-1">
                      <span className="block text-lg leading-snug font-medium">{product.name}</span>
                      <span className="num text-sm text-ink-2">{product.barcode ?? t("label.no_code")}{product.barcode && !readable && `, ${t("label.bad_code")}`}</span>
                    </span>
                    {readable ? (
                      <span className="flex items-center gap-2">
                        {stock > 1 && stock <= MOST && <Button look="quiet" className="px-2" onClick={() => set(String(stock))}>{t("label.stock")} ({quantity(String(stock))} {unit(product.unit)})</Button>}
                        <span className="w-20"><input aria-label={`${t("label.count")}: ${product.name}`} inputMode="numeric" value={row.count} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} aria-invalid={parseNumber(row.count, 0) === null} className={`${inputClass} num text-right`} /></span>
                      </span>
                    ) : !product.barcode && can("manage_products") && <Button busy={make.isPending} onClick={() => make.mutate(product)}>{t("label.make")}</Button>}
                    <button type="button" aria-label={`${t("pos.remove")}: ${product.name}`} onClick={() => setChosen(rows.filter((r) => r !== row))} className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-khata-soft hover:text-khata"><X size={18} aria-hidden /></button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="space-y-4 px-4 py-6 lg:px-8 lg:pt-0">
            <SelectField label={t("label.paper")} value={paper} onChange={(v) => setPaper(v as Paper)}>{(Object.keys(PAPERS) as Paper[]).map((key) => <option key={key} value={key}>{t(`label.${key}`)}</option>)}</SelectField>
            <fieldset>
              <legend className="mb-1 font-medium">{t("label.show")}</legend>
              {(["shop", "price"] as const).map((key) => <label key={key} className="flex min-h-10 cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 accent-brand" checked={show[key]} onChange={(e) => setShow({ ...show, [key]: e.target.checked })} />{t(`label.${key}`)}</label>)}
            </fieldset>
            <p className="text-sm text-ink-2">{t("label.hint")}</p>
            {total > MOST && <p className="font-medium text-amber">{t("label.most", { count: count(MOST) })}</p>}
            {labels.length > 0 && <div><h2 className="mb-2 font-medium">{t("label.preview")}</h2><div className="inline-block border border-line-strong"><Label product={labels[0]} paper={paper} show={show} /></div></div>}
          </section>
        </div>
      </div>
      {/* Only the printer sees these. The page size follows the chosen paper. */}
      <style media="print">{`@page { size: ${size.page}; margin: 0; } main { padding: 0 !important; }`}</style>
      <div className={`labels ${size.sheet ? "labels-sheet" : ""}`} aria-hidden>{labels.map((product, index) => <Label key={index} product={product} paper={paper} show={show} />)}</div>
    </>
  );
}

const QUIET = 10;
function Label({ product, paper, show }: { product: Product; paper: Paper; show: { shop: boolean; price: boolean } }) {
  const { money } = useI18n();
  const { shop } = useSession();
  const { width, height } = PAPERS[paper];
  const widths = barcode(product.barcode ?? "") ?? [];
  const start = (index: number) => widths.slice(0, index).reduce((sum, w) => sum + w, QUIET);
  const modules = start(widths.length) + QUIET;
  return (
    <div className="label flex flex-col items-center justify-center overflow-hidden bg-white text-center text-black" style={{ width: `${width}mm`, height: `${height}mm`, padding: "1.2mm" }}>
      {show.shop && <span className="w-full shrink-0 truncate text-[2.4mm] leading-[3.2mm]">{shop.name}</span>}
      <span className="w-full shrink-0 truncate text-[2.8mm] leading-[4mm] font-semibold">{product.name}</span>
      <svg viewBox={`0 0 ${modules} 30`} preserveAspectRatio="none" shapeRendering="crispEdges" className="min-h-0 w-full flex-1" style={{ maxWidth: `${modules * 0.36}mm` }}>
        {widths.map((w, i) => i % 2 === 0 && <rect key={i} x={start(i)} y="0" width={w} height="30" fill="#000" />)}
      </svg>
      <span className="num shrink-0 text-[2.4mm] leading-[3mm] tracking-wider">{product.barcode}</span>
      {show.price && <span className="num shrink-0 text-[3.4mm] leading-[4.2mm] font-bold">{money(product.sale_price)}</span>}
    </div>
  );
}
